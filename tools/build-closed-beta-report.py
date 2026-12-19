import argparse
import hashlib
import json
import re
import shutil
import subprocess
from datetime import date
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


INK = RGBColor(11, 37, 69)
BLUE = RGBColor(46, 116, 181)
DARK_BLUE = RGBColor(31, 77, 120)
MUTED = RGBColor(91, 101, 115)
LIGHT_FILL = "F2F4F7"
CALLOUT_FILL = "E8EEF5"
WHITE = RGBColor(255, 255, 255)


def set_run_font(run, name="Calibri", size=11, color=None, bold=None, italic=None):
    run.font.name = name
    run._element.get_or_add_rPr().rFonts.set(qn("w:ascii"), name)
    run._element.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), name)
    run.font.size = Pt(size)
    if color is not None:
        run.font.color.rgb = color
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic


def set_cell_fill(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=80, start=120, bottom=80, end=120):
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for edge, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        element = tc_mar.find(qn(f"w:{edge}"))
        if element is None:
            element = OxmlElement(f"w:{edge}")
            tc_mar.append(element)
        element.set(qn("w:w"), str(value))
        element.set(qn("w:type"), "dxa")


def set_table_geometry(table, widths, indent=120):
    total = sum(widths)
    table.autofit = False
    tbl_pr = table._tbl.tblPr
    layout = tbl_pr.find(qn("w:tblLayout"))
    if layout is None:
        layout = OxmlElement("w:tblLayout")
        tbl_pr.append(layout)
    layout.set(qn("w:type"), "fixed")

    tbl_w = tbl_pr.find(qn("w:tblW"))
    if tbl_w is None:
        tbl_w = OxmlElement("w:tblW")
        tbl_pr.append(tbl_w)
    tbl_w.set(qn("w:w"), str(total))
    tbl_w.set(qn("w:type"), "dxa")

    tbl_ind = tbl_pr.find(qn("w:tblInd"))
    if tbl_ind is None:
        tbl_ind = OxmlElement("w:tblInd")
        tbl_pr.append(tbl_ind)
    tbl_ind.set(qn("w:w"), str(indent))
    tbl_ind.set(qn("w:type"), "dxa")

    grid = table._tbl.tblGrid
    for child in list(grid):
        grid.remove(child)
    for width in widths:
        grid_col = OxmlElement("w:gridCol")
        grid_col.set(qn("w:w"), str(width))
        grid.append(grid_col)

    for row in table.rows:
        for index, cell in enumerate(row.cells):
            width = widths[min(index, len(widths) - 1)]
            tc_pr = cell._tc.get_or_add_tcPr()
            tc_w = tc_pr.find(qn("w:tcW"))
            if tc_w is None:
                tc_w = OxmlElement("w:tcW")
                tc_pr.append(tc_w)
            tc_w.set(qn("w:w"), str(width))
            tc_w.set(qn("w:type"), "dxa")
            set_cell_margins(cell)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER


def set_table_borders(table, color="D8DEE7", size="6"):
    tbl_pr = table._tbl.tblPr
    borders = tbl_pr.find(qn("w:tblBorders"))
    if borders is None:
        borders = OxmlElement("w:tblBorders")
        tbl_pr.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        element = borders.find(qn(f"w:{edge}"))
        if element is None:
            element = OxmlElement(f"w:{edge}")
            borders.append(element)
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), size)
        element.set(qn("w:space"), "0")
        element.set(qn("w:color"), color)


def add_page_field(paragraph, field_name):
    run = paragraph.add_run()
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instruction = OxmlElement("w:instrText")
    instruction.set(qn("xml:space"), "preserve")
    instruction.text = field_name
    separate = OxmlElement("w:fldChar")
    separate.set(qn("w:fldCharType"), "separate")
    value = OxmlElement("w:t")
    value.text = "1"
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.extend((begin, instruction, separate, value, end))
    set_run_font(run, size=9, color=MUTED)


def add_inline_markdown(paragraph, text, size=11, color=None):
    parts = re.split(r"(\*\*.+?\*\*|`.+?`)", text)
    for part in parts:
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            run = paragraph.add_run(part[2:-2])
            set_run_font(run, size=size, color=color, bold=True)
        elif part.startswith("`") and part.endswith("`"):
            run = paragraph.add_run(part[1:-1])
            set_run_font(run, name="Consolas", size=max(9, size - 1), color=DARK_BLUE)
        else:
            run = paragraph.add_run(part)
            set_run_font(run, size=size, color=color)


def create_bullet_numbering(document):
    numbering = document.part.numbering_part.element
    abstract_ids = [int(node.get(qn("w:abstractNumId"))) for node in numbering.findall(qn("w:abstractNum"))]
    num_ids = [int(node.get(qn("w:numId"))) for node in numbering.findall(qn("w:num"))]
    abstract_id = max(abstract_ids, default=0) + 1
    num_id = max(num_ids, default=0) + 1

    abstract = OxmlElement("w:abstractNum")
    abstract.set(qn("w:abstractNumId"), str(abstract_id))
    multi = OxmlElement("w:multiLevelType")
    multi.set(qn("w:val"), "singleLevel")
    abstract.append(multi)
    level = OxmlElement("w:lvl")
    level.set(qn("w:ilvl"), "0")
    start = OxmlElement("w:start")
    start.set(qn("w:val"), "1")
    num_fmt = OxmlElement("w:numFmt")
    num_fmt.set(qn("w:val"), "bullet")
    level_text = OxmlElement("w:lvlText")
    level_text.set(qn("w:val"), "•")
    justification = OxmlElement("w:lvlJc")
    justification.set(qn("w:val"), "left")
    p_pr = OxmlElement("w:pPr")
    tabs = OxmlElement("w:tabs")
    tab = OxmlElement("w:tab")
    tab.set(qn("w:val"), "num")
    tab.set(qn("w:pos"), "720")
    tabs.append(tab)
    indent = OxmlElement("w:ind")
    indent.set(qn("w:left"), "720")
    indent.set(qn("w:hanging"), "360")
    p_pr.extend((tabs, indent))
    level.extend((start, num_fmt, level_text, justification, p_pr))
    abstract.append(level)
    numbering.append(abstract)

    num = OxmlElement("w:num")
    num.set(qn("w:numId"), str(num_id))
    abstract_ref = OxmlElement("w:abstractNumId")
    abstract_ref.set(qn("w:val"), str(abstract_id))
    num.append(abstract_ref)
    numbering.append(num)
    return num_id


def add_bullet(document, text, num_id):
    paragraph = document.add_paragraph(style="Normal")
    p_pr = paragraph._p.get_or_add_pPr()
    num_pr = OxmlElement("w:numPr")
    ilvl = OxmlElement("w:ilvl")
    ilvl.set(qn("w:val"), "0")
    num_id_element = OxmlElement("w:numId")
    num_id_element.set(qn("w:val"), str(num_id))
    num_pr.extend((ilvl, num_id_element))
    p_pr.append(num_pr)
    paragraph.paragraph_format.space_after = Pt(8)
    paragraph.paragraph_format.line_spacing = 1.167
    add_inline_markdown(paragraph, text)
    return paragraph


def configure_styles(document):
    normal = document.styles["Normal"]
    normal.font.name = "Calibri"
    normal._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
    normal._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
    normal.font.size = Pt(11)
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.10

    style_tokens = {
        "Heading 1": (16, BLUE, 16, 8),
        "Heading 2": (13, BLUE, 12, 6),
        "Heading 3": (12, DARK_BLUE, 8, 4),
    }
    for style_name, (size, color, before, after) in style_tokens.items():
        style = document.styles[style_name]
        style.font.name = "Calibri"
        style._element.rPr.rFonts.set(qn("w:ascii"), "Calibri")
        style._element.rPr.rFonts.set(qn("w:hAnsi"), "Calibri")
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = color
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True


def add_running_furniture(document):
    section = document.sections[0]
    header = section.header
    header.is_linked_to_previous = False
    paragraph = header.paragraphs[0]
    paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT
    paragraph.paragraph_format.space_after = Pt(0)
    set_run_font(paragraph.add_run("FINPILOT  |  CLOSED BETA REPORT"), size=9, color=MUTED, bold=True)

    footer = section.footer
    footer.is_linked_to_previous = False
    paragraph = footer.paragraphs[0]
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.space_before = Pt(0)
    paragraph.paragraph_format.space_after = Pt(0)
    set_run_font(paragraph.add_run("Closed beta - không phải khuyến nghị đầu tư  |  Trang "), size=9, color=MUTED)
    add_page_field(paragraph, "PAGE")
    set_run_font(paragraph.add_run(" / "), size=9, color=MUTED)
    add_page_field(paragraph, "NUMPAGES")


def validate_release_package(root_path, package_path, source_commit, package_sha256):
    if not root_path.is_dir():
        raise ValueError(f"root_path is not a directory: {root_path}")
    if not package_path.is_file():
        raise ValueError(f"package_path is not a file: {package_path}")

    digest = hashlib.sha256()
    with package_path.open("rb") as package_file:
        for chunk in iter(lambda: package_file.read(1024 * 1024), b""):
            digest.update(chunk)
    if digest.hexdigest().lower() != package_sha256.lower():
        raise ValueError("package_path SHA-256 does not match the report")

    validator = root_path / "tools" / "validate-closed-beta-package.ps1"
    if not validator.is_file():
        raise ValueError(f"closed beta package validator is missing: {validator}")
    powershell = shutil.which("powershell.exe") or shutil.which("pwsh")
    if not powershell:
        raise ValueError("PowerShell is required to validate the closed beta package")
    completed = subprocess.run(
        [
            powershell,
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(validator),
            "-RootPath",
            str(root_path),
            "-PackagePath",
            str(package_path),
            "-ExpectedSourceCommit",
            source_commit,
            "-ExpectedWorkingTree",
            "clean",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if completed.returncode != 0:
        detail = (completed.stderr or completed.stdout or "unknown validation error").strip()
        raise ValueError(f"closed beta package validation failed: {detail}")


def load_release_evidence(evidence_path, version, source_commit, package_sha256):
    try:
        evidence = json.loads(evidence_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"verification_json is not readable JSON: {error}") from error
    if evidence.get("schema_version") != "finpilot-release-evidence-v1":
        raise ValueError("verification_json schema_version is invalid")
    if evidence.get("version") != version:
        raise ValueError("verification_json version does not match the report")
    if str(evidence.get("source_commit") or "").lower() != source_commit.lower():
        raise ValueError("verification_json source_commit does not match the report")
    if str(evidence.get("package_sha256") or "").lower() != package_sha256.lower():
        raise ValueError("verification_json package_sha256 does not match the report")
    if evidence.get("overall_status") != "ready_closed_beta":
        raise ValueError("verification_json is not approved for a closed beta report")
    gates = evidence.get("gates")
    if not isinstance(gates, dict):
        raise ValueError("verification_json gates must be an object")
    required_gates = ("syntax", "regression", "release_check", "secret_scan", "diff_hygiene", "live_e2e")
    failed = [
        name for name in required_gates
        if not isinstance(gates.get(name), dict) or gates[name].get("status") != "passed"
    ]
    if failed:
        raise ValueError(f"verification_json has incomplete required gates: {', '.join(failed)}")
    ws_gate = gates.get("ws_live")
    if not isinstance(ws_gate, dict) or ws_gate.get("status") not in {"passed", "partial_market_closed"}:
        raise ValueError("verification_json ws_live gate is missing or not releasable")
    ws_reason = str(ws_gate.get("reason") or "").strip()
    ws_evidence = ws_gate.get("evidence")
    if not ws_reason or not isinstance(ws_evidence, dict):
        raise ValueError("verification_json ws_live gate lacks machine-readable evidence")
    required_ws_flags = ("tap_installed", "shared_worker_tap_installed", "root_found")
    if any(ws_evidence.get(name) is not True for name in required_ws_flags):
        raise ValueError("verification_json ws_live gate lacks tap/root proof")
    try:
        tap_frames = int(ws_evidence.get("tap_captured_frames", 0))
        protocol_frames = int(ws_evidence.get("protocol_evidence_count", 0))
        ticks = int(ws_evidence.get("ws_feed_tick_count", 0))
    except (TypeError, ValueError) as error:
        raise ValueError("verification_json ws_live evidence counts are invalid") from error
    if tap_frames < 1 or protocol_frames < 1:
        raise ValueError("verification_json ws_live evidence has no captured protocol frame")
    if ws_gate["status"] == "passed" and ticks < 1:
        raise ValueError("verification_json ws_live passed without an accepted tick")
    if ws_gate["status"] == "partial_market_closed" and ticks != 0:
        raise ValueError("verification_json ws_live partial status conflicts with accepted ticks")

    ai_gate = gates.get("ai_canary")
    if not isinstance(ai_gate, dict) or ai_gate.get("status") not in {"passed", "skipped_no_secret"}:
        raise ValueError("verification_json ai_canary gate is missing or invalid")
    ai_reason = str(ai_gate.get("reason") or "").strip()
    ai_evidence = ai_gate.get("evidence")
    if not ai_reason or not isinstance(ai_evidence, dict):
        raise ValueError("verification_json ai_canary gate lacks machine-readable evidence")
    requested = ai_evidence.get("requested")
    connected = ai_evidence.get("connected")
    chat_ok = ai_evidence.get("chat_ok")
    if ai_gate["status"] == "passed":
        if requested is not True or connected is not True or chat_ok is not True:
            raise ValueError("verification_json ai_canary passed without connection/chat proof")
    elif requested is not False or connected is not False or chat_ok is not False:
        raise ValueError("verification_json ai_canary skip status is inconsistent")
    summary = str(evidence.get("summary") or "").strip()
    if not summary or len(summary) > 280:
        raise ValueError("verification_json summary must contain 1-280 characters")
    return summary


def add_title_block(document, version, report_date, source_commit, package_sha256, verification_summary):
    kicker = document.add_paragraph()
    kicker.paragraph_format.space_before = Pt(8)
    kicker.paragraph_format.space_after = Pt(4)
    set_run_font(kicker.add_run("BÁO CÁO PHÁT HÀNH CÓ KIỂM SOÁT"), size=10, color=BLUE, bold=True)

    title = document.add_paragraph()
    title.paragraph_format.space_before = Pt(0)
    title.paragraph_format.space_after = Pt(4)
    set_run_font(title.add_run(f"FinPilot Closed Beta {version}"), size=24, color=INK, bold=True)

    subtitle = document.add_paragraph()
    subtitle.paragraph_format.space_before = Pt(0)
    subtitle.paragraph_format.space_after = Pt(14)
    set_run_font(subtitle.add_run("Đánh giá mức sẵn sàng, phạm vi bàn giao và kế hoạch kiểm chứng thực tế"), size=13, color=MUTED)

    table = document.add_table(rows=5, cols=2)
    set_table_geometry(table, [2700, 6660])
    set_table_borders(table)
    rows = [
        ("Ngày báo cáo", report_date),
        ("Nền tảng", "Chrome/Brave Manifest V3 trên SSI iBoard"),
        ("Source commit", source_commit),
        ("SHA-256 ZIP", package_sha256),
        ("Release gates", "PASS - đối chiếu verification JSON"),
    ]
    for row, (label, value) in zip(table.rows, rows):
        set_cell_fill(row.cells[0], LIGHT_FILL)
        row.cells[0].paragraphs[0].paragraph_format.space_after = Pt(0)
        row.cells[1].paragraphs[0].paragraph_format.space_after = Pt(0)
        set_run_font(row.cells[0].paragraphs[0].add_run(label), size=10.5, color=INK, bold=True)
        display_value = value if label != "SHA-256 ZIP" or len(value) < 40 else f"{value[:32]}...{value[-12:]}"
        set_run_font(row.cells[1].paragraphs[0].add_run(display_value), size=10.5, color=INK)

    document.add_paragraph().paragraph_format.space_after = Pt(0)
    callout = document.add_table(rows=1, cols=1)
    set_table_geometry(callout, [9360])
    set_table_borders(callout, color="A9BDD3", size="8")
    set_cell_fill(callout.cell(0, 0), CALLOUT_FILL)
    paragraph = callout.cell(0, 0).paragraphs[0]
    paragraph.paragraph_format.space_after = Pt(0)
    set_run_font(paragraph.add_run("Kết luận: "), size=11, color=INK, bold=True)
    set_run_font(
        paragraph.add_run(f"Sẵn sàng phát hành closed beta có kiểm soát. {verification_summary}"),
        size=11,
        color=INK,
    )


def parse_report_body(document, markdown_text, bullet_num_id):
    lines = markdown_text.splitlines()
    started = False
    paragraph_buffer = []

    def flush_paragraph():
        if not paragraph_buffer:
            return
        text = " ".join(paragraph_buffer).strip()
        paragraph_buffer.clear()
        if not text:
            return
        paragraph = document.add_paragraph(style="Normal")
        add_inline_markdown(paragraph, text)

    for raw_line in lines:
        line = raw_line.strip()
        if line.startswith("## 1."):
            started = True
        if not started:
            continue
        if not line:
            flush_paragraph()
            continue
        if line.startswith("### "):
            flush_paragraph()
            document.add_paragraph(line[4:].strip(), style="Heading 2")
        elif line.startswith("## "):
            flush_paragraph()
            document.add_paragraph(line[3:].strip(), style="Heading 1")
        elif line.startswith("- "):
            flush_paragraph()
            add_bullet(document, line[2:].strip(), bullet_num_id)
        else:
            paragraph_buffer.append(line)
    flush_paragraph()
    if not started:
        raise ValueError("Report body must contain a numbered section starting with '## 1.'")


def build_report(
    input_path,
    output_path,
    root_path,
    package_path,
    version,
    report_date,
    source_commit,
    package_sha256,
    verification_path,
):
    if not re.fullmatch(r"[0-9a-fA-F]{40}", source_commit or ""):
        raise ValueError("source_commit must be a full 40-character Git commit hash")
    if not re.fullmatch(r"[0-9a-fA-F]{64}", package_sha256 or ""):
        raise ValueError("package_sha256 must be a full 64-character SHA-256 digest")
    validate_release_package(root_path, package_path, source_commit, package_sha256)
    verification_summary = load_release_evidence(
        verification_path,
        version,
        source_commit,
        package_sha256,
    )
    markdown_text = input_path.read_text(encoding="utf-8")
    document = Document()
    section = document.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(1)
    section.right_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)
    section.start_type = WD_SECTION.NEW_PAGE

    configure_styles(document)
    add_running_furniture(document)
    bullet_num_id = create_bullet_numbering(document)
    add_title_block(document, version, report_date, source_commit, package_sha256, verification_summary)
    parse_report_body(document, markdown_text, bullet_num_id)

    document.core_properties.title = f"Báo cáo FinPilot Closed Beta {version}"
    document.core_properties.subject = "Đánh giá mức sẵn sàng và kế hoạch closed beta"
    document.core_properties.author = "FinPilot"
    document.core_properties.keywords = "FinPilot, closed beta, SSI iBoard, setup quality"
    document.core_properties.comments = "Generated from the version-controlled closed beta report."

    output_path.parent.mkdir(parents=True, exist_ok=True)
    document.save(output_path)


def main():
    parser = argparse.ArgumentParser(description="Build the FinPilot closed beta report DOCX")
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--root-path", type=Path, required=True)
    parser.add_argument("--package-path", type=Path, required=True)
    parser.add_argument("--version", default="0.13.2")
    parser.add_argument("--report-date", default=date.today().strftime("%d/%m/%Y"))
    parser.add_argument("--source-commit", required=True)
    parser.add_argument("--package-sha256", required=True)
    parser.add_argument("--verification-json", type=Path, required=True)
    args = parser.parse_args()
    build_report(
        args.input.resolve(),
        args.output.resolve(),
        args.root_path.resolve(),
        args.package_path.resolve(),
        args.version,
        args.report_date,
        args.source_commit,
        args.package_sha256,
        args.verification_json.resolve(),
    )


if __name__ == "__main__":
    main()
