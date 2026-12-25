"""PDF and Excel reports."""
import io
from datetime import datetime
from xml.sax.saxutils import escape

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from . import services as sv, views
from .db import ROOT

pdfmetrics.registerFont(TTFont("DejaVu", str(ROOT / "assets/fonts/DejaVuSans.ttf")))
pdfmetrics.registerFont(TTFont("DejaVu-Bold", str(ROOT / "assets/fonts/DejaVuSans-Bold.ttf")))

NOTICE = ("All readings are synthetic. Money amounts are scenario estimates, not actual losses. "
          "This report has no legal force.")
PRIORITY = {"Critical": "Critical", "High": "High", "Medium": "Medium", "Low": "Low"}
SOURCE = {"synthetic": "Synthetic sensors", "csv": "CSV upload"}


def money(x):
    return "no data" if x is None else f"${x:,.0f}"


def dt(x):
    return f"{x:%d %b %Y %H:%M}" if x else ""


def build(db, date_from=None, date_to=None) -> dict:
    events = views.filter_events(db, date_from=date_from, date_to=date_to)
    ok = views.real(events)
    now = sv.model_now(db)
    repairs = [(e, sv.comparison(db, e)) for e in events if e.task and e.task.completed_date]
    verified = [(e, c) for e, c in repairs if e.status == "Verified"]
    return {"now": now, "settings": sv.get_settings(db), "events": events, "repairs": repairs, "from": date_from, "to": date_to,
            "tasks": [views.task_row(e, now) for e in events if e.task],
            "summary": {"events": len(events), "confirmed": sum(e.status in sv.CONFIRMED for e in events),
                        "false_positive": len(events) - len(ok), "repaired": len(repairs), "verified": len(verified),
                        "loss": sum(e.financial_loss for e in ok), "loss_min": sum(e.loss_min for e in ok),
                        "loss_max": sum(e.loss_max for e in ok),
                        "repair_cost": sum(e.task.repair_cost for e, _ in repairs),
                        "savings": sum(c["savings_forecast"] for _, c in verified)}}


def summary_rows(r):
    s, st = r["summary"], r["settings"]
    return [
        ("Events detected", s["events"]), ("Leaks confirmed", s["confirmed"]),
        ("False positives", s["false_positive"]), ("Repairs completed", s["repaired"]),
        ("Verified", s["verified"]),
        ("Estimated loss, base case", money(s["loss"])),
        ("Estimate range", f"{money(s['loss_min'])} – {money(s['loss_max'])}"),
        ("Cost of completed repairs", money(s["repair_cost"])),
        (f"Prevented loss, {st['forecast_days']:.0f}-day forecast", money(s["savings"])),
        ("Assumed gas price", f"${st['price_per_m3']:.2f} per m³"),
        ("Methane fraction", f"{st['methane_fraction']:.0%}"), ("Emission rate uncertainty", f"±{st['uncertainty']:.0%}"),
    ]


EVENT_HEAD = ["#", "Unit", "Coordinates", "Detected", "Source", "kg/h", "Hours", "Confidence",
              "Loss min", "Loss base", "Loss max", "Priority", "Score", "Status"]
TASK_HEAD = ["Event", "Unit", "Assignee", "Description", "Due", "Completed", "Cost", "Status"]
RESULT_HEAD = ["Event", "Unit", "Repair date", "Before, ppm", "After, ppm", "Before, kg/h", "After, kg/h",
               "Readings after", "Gas saved, m³ (forecast)", "Savings (forecast)", "Outcome"]


def xlsx(r) -> bytes:
    wb = Workbook()

    def sheet(title, head, rows, widths):
        ws = wb.create_sheet(title)
        ws.append([NOTICE])
        ws["A1"].font = Font(italic=True, color="9C5700")
        ws.append(head)
        for c in ws[2]:
            c.font, c.fill = Font(bold=True, color="FFFFFF"), PatternFill("solid", fgColor="1F3A4D")
            c.alignment = Alignment(wrap_text=True, vertical="center")
        for row in rows:
            ws.append(row)
            for c in ws[ws.max_row]:
                if isinstance(c.value, str):
                    c.data_type = "s"  # user input starting with "=" stays text
                elif isinstance(c.value, datetime):
                    c.number_format = "dd mmm yyyy hh:mm"
        for i, w in enumerate(widths, 1):
            ws.column_dimensions[get_column_letter(i)].width = w
        ws.freeze_panes = "A3"
        return ws

    wb.remove(wb.active)
    sheet("Summary", ["Metric", "Value"], [list(x) for x in summary_rows(r)], [52, 28])
    ws = sheet("Events", EVENT_HEAD + ["Reason"], [[
        e.id, e.equipment.name, f"{e.equipment.latitude:.4f}, {e.equipment.longitude:.4f}", e.detected_at,
        SOURCE[e.detection_source], round(e.estimated_emission_rate, 1), e.duration_h, e.confidence_level,
        round(e.loss_min), round(e.financial_loss), round(e.loss_max), PRIORITY[e.priority], e.priority_score,
        sv.STATUSES[e.status], e.reason] for e in r["events"]], [6, 30, 18, 17, 24, 9, 9, 12, 12, 14, 12, 13, 8, 22, 90])
    ws.auto_filter.ref = f"A2:{get_column_letter(ws.max_column)}{ws.max_row}"
    for row in ws.iter_rows(min_row=3, min_col=8, max_col=11):
        row[0].number_format = "0%"
        for c in row[1:]:
            c.number_format = '"$"#,##0'
    sheet("Repairs", TASK_HEAD, [[t["event_id"], t["equipment"], t["assigned_to"], t["description"], t["planned_date"],
                                t["completed_date"], t["repair_cost"], sv.STATUSES[t["status"]]] for t in r["tasks"]],
          [10, 30, 24, 50, 17, 17, 12, 22])
    n = lambda x, d=1: None if x is None else round(x, d)
    sheet("Before and after", RESULT_HEAD, [[
        e.id, e.equipment.name, c["repaired_at"], n(c["ppm_before"]), n(c["ppm_after"]), n(c["rate_before"]),
        n(c["rate_after"]), c["readings_after"], n(c["saved_m3_forecast"], 0), n(c["savings_forecast"], 0),
        sv.STATUSES[e.status]] for e, c in r["repairs"]], [10, 30, 17, 11, 12, 11, 12, 12, 20, 18, 22])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def pdf(r) -> bytes:
    body = ParagraphStyle("b", fontName="DejaVu", fontSize=8, leading=10.5)
    small = ParagraphStyle("s", parent=body, fontSize=7, leading=9)
    head = ParagraphStyle("h", parent=small, fontName="DejaVu-Bold", textColor=colors.white)
    h1 = ParagraphStyle("h1", fontName="DejaVu-Bold", fontSize=17, leading=22)
    h2 = ParagraphStyle("h2", fontName="DejaVu-Bold", fontSize=11, leading=15, spaceBefore=10, spaceAfter=5)
    p = lambda x, st=small: Paragraph(escape(str(x)), st)

    def table(header, rows, widths):
        t = Table([[p(x, head) for x in header]] + [[p(x) for x in row] for row in rows],
                  colWidths=[w * mm for w in widths], repeatRows=1)
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1F3A4D")), ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LINEBELOW", (0, 1), (-1, -1), 0.4, colors.HexColor("#C9D1D6")),
            ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))
        return t

    period = "all available data"
    if r["from"] or r["to"]:
        period = " ".join(x for x in (f"from {r['from']:%d %b %Y}" if r["from"] else "", f"to {r['to']:%d %b %Y}" if r["to"] else "") if x)
    story = [Paragraph("Methane Intelligence report", h1), p(f"Period: {period}. Demo time: {dt(r['now'])} UTC.", body),
             Spacer(1, 4), Paragraph(escape(NOTICE), ParagraphStyle("n", parent=body, textColor=colors.HexColor("#9C5700"))),
             Paragraph("Summary", h2), table(["Metric", "Value"], summary_rows(r), [95, 60]),
             Paragraph("Detected events", h2)]
    if r["events"]:
        story.append(table(["#", "Unit", "Detected", "Source", "kg/h", "Hours", "Conf.", "Loss: min / base / max", "Priority", "Status"],
            [[e.id, e.equipment.name, dt(e.detected_at), SOURCE[e.detection_source], f"{e.estimated_emission_rate:.1f}",
              f"{e.duration_h:.0f}", f"{e.confidence_level:.0%}",
              f"{money(e.loss_min)} / {money(e.financial_loss)} / {money(e.loss_max)}",
              f"{PRIORITY[e.priority]} ({e.priority_score:.0f})", sv.STATUSES[e.status]] for e in r["events"]],
            [9, 44, 28, 32, 14, 13, 14, 48, 32, 34]))
        story.append(Paragraph("Analysis results", h2))
        story += [p(f"#{e.id}, {e.equipment.name}. {e.reason}", body) for e in r["events"]]
    else:
        story.append(p("No events in the selected period.", body))
    story.append(Paragraph("Repair work", h2))
    story.append(table(["#", "Unit", "Assignee", "Description", "Due", "Cost", "Status"],
        [[t["event_id"], t["equipment"], t["assigned_to"], t["description"], dt(t["planned_date"]), money(t["repair_cost"]),
          sv.STATUSES[t["status"]]] for t in r["tasks"]], [16, 46, 36, 76, 28, 24, 40])
        if r["tasks"] else p("No repair tasks.", body))
    story.append(Paragraph("Before and after repair", h2))
    f1 = lambda x: "no data" if x is None else f"{x:.1f}"
    story.append(table(["#", "Unit", "Repair date", "Before, ppm", "After, ppm", "Before, kg/h", "After, kg/h", "Savings, forecast", "Outcome"],
        [[e.id, e.equipment.name, dt(c["repaired_at"]), f1(c["ppm_before"]), f1(c["ppm_after"]), f1(c["rate_before"]),
          f1(c["rate_after"]), money(c["savings_forecast"]), sv.STATUSES[e.status]] for e, c in r["repairs"]],
        [16, 50, 30, 22, 24, 22, 26, 34, 42]) if r["repairs"] else p("No completed repairs.", body))

    def footer(canvas, doc):
        canvas.setFont("DejaVu", 7)
        canvas.drawString(14 * mm, 8 * mm, "Synthetic data, amounts are estimates")
        canvas.drawRightString(landscape(A4)[0] - 14 * mm, 8 * mm, f"Page {doc.page}")

    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=14 * mm, rightMargin=14 * mm, topMargin=13 * mm,
                      bottomMargin=15 * mm, title="Methane Intelligence report").build(story, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()
