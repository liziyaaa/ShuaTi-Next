"""Build the editable blank XLSX template for the import screen."""

from pathlib import Path

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

w = Workbook()
s = w.active
s.title = "我的题库"
headers = ["题干", "正确答案", "解析"] + ["选项" + x for x in "ABCDEFG"]
for sheet in [s]:
    sheet.append(headers)
    sheet.freeze_panes = "B2"
    sheet.sheet_view.showGridLines = True
    sheet.row_dimensions[1].height = 30
    for j, c in enumerate(sheet[1]):
        c.font = Font(name="Microsoft YaHei", size=11, b=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="2563EB" if j < 3 else "183D95")
        c.alignment = Alignment(vertical="center", horizontal="center")
        sheet.column_dimensions[get_column_letter(j + 1)].width = [
            45,
            18,
            36,
            16,
            16,
            16,
            16,
            16,
            16,
            16,
        ][j]
    sheet["A1"].comment = Comment(
        "从第 2 行开始填写。",
        "我爱刷题",
    )
    sheet["B1"].comment = Comment(
        "多选用 AC。判断用 对 / 错。填空可把答案放在题干的花括号里，此列留空。",
        "我爱刷题",
    )
w.save(Path(__file__).resolve().parents[1] / "frontend/template.xlsx")
