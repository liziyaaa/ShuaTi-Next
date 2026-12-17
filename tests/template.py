"""Build the editable two-sheet XLSX fixture and example for the import screen."""

from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.comments import Comment

w = Workbook()
s = w.active
s.title = "我的题库"
headers = ["题干", "正确答案", "解析"] + ["选项" + x for x in "ABCDEFG"]
example = w.create_sheet("填写示例")
for sheet in [s, example]:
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
        "从第 2 行开始填写。可参阅「填写示例」工作表，导入时只勾选所需的表。",
        "我爱刷题",
    )
    sheet["B1"].comment = Comment(
        "多选用 AC。判断用 对 / 错。填空可把答案放在题干的花括号里，此列留空。",
        "我爱刷题",
    )
for n, row in enumerate(
    [
        [
            "数字电路中，一位二进制数可以表示几种状态？",
            "B",
            "一位可以为 0 或 1。",
            "1 种",
            "2 种",
            "4 种",
        ],
        [
            "下面哪些属于无源元件？",
            "AC",
            "电阻、电容均为无源元件。",
            "电阻",
            "运算放大器",
            "电容",
        ],
        ["串联电路中各元件的电流相同。", "对", "串联时各元件位于同一路径。"],
        ["电阻的国际单位是{欧姆}。", None, "单位符号为 Ω。"],
        ["1 A 等于 ____ mA。", "1000", "毫表示千分之一。"],
        ["简述电容器的作用。", "储存电荷，可以用于滤波和耦合。", "问答题采用自评。"],
    ],
    2,
):
    example.append(row)
    example.row_dimensions[n].height = 40
    for c in example[n]:
        c.alignment = Alignment(wrap_text=True, vertical="center")
        if n % 2 == 0:
            c.fill = PatternFill("solid", fgColor="EFF5FF")
w.save(Path(__file__).resolve().parents[1] / "frontend/template.xlsx")
