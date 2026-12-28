"""Shared widgets, catalog loading and background operation boundary."""

import json
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path
from typing import Any

from PySide6.QtCore import Qt, QThread, Signal
from PySide6.QtGui import QIcon, QResizeEvent, QTextOption
from PySide6.QtWidgets import (
    QBoxLayout,
    QComboBox,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QPlainTextEdit,
    QPushButton,
    QVBoxLayout,
    QWidget,
)

from .network import safe_error

ROOT = Path(__file__).parent
ACCENT = "#007565"
ASSET = ROOT / "bundle" / "icon.png"
if not ASSET.exists():
    ASSET = ROOT.parents[1] / "frontend" / "public" / "icon.png"


@lru_cache(maxsize=6)
def catalog(language: str) -> dict[str, str]:
    result = {}
    for file in sorted((ROOT / "locales" / language).glob("*.json")):
        result.update(json.loads(file.read_text(encoding="utf-8")))
    return result


def icon():
    return QIcon(str(ASSET))


class Worker(QThread):
    progress = Signal(str, int)

    def __init__(self, work: Callable[[Callable[[str, int], None]], Any]):
        super().__init__()
        self.work = work
        self.result: Any = None
        self.error = ""

    def run(self):
        try:
            self.result = self.work(self.progress.emit)
        except Exception as exc:
            self.error = safe_error(exc)
        finally:
            # Drop task captures (in particular passwords) before reporting results.
            self.work = lambda callback: None


def label(text: str, role: str = "text", selectable: bool = False) -> QLabel:
    widget = QLabel()
    widget.setTextFormat(Qt.TextFormat.PlainText)
    widget.setWordWrap(True)
    widget.setProperty("role", role)
    if selectable:
        widget.setTextInteractionFlags(
            Qt.TextInteractionFlag.TextSelectableByMouse
            | Qt.TextInteractionFlag.TextSelectableByKeyboard
        )
    widget.setText(text)
    return widget


def button(text: str, name: str, action: Callable[[], Any], role: str = "secondary") -> QPushButton:
    btn = QPushButton(text)
    btn.setObjectName(name)
    btn.setProperty("role", role)
    btn.clicked.connect(lambda _: action())
    btn.setMinimumHeight(38)
    btn.setCursor(Qt.CursorShape.PointingHandCursor)
    return btn


def edit(name: str, value: str = "", secret=False) -> QLineEdit:
    widget = QLineEdit()
    widget.setObjectName(name)
    widget.setMinimumWidth(84)
    widget.setMaxLength(1024)
    if secret:
        widget.setEchoMode(QLineEdit.EchoMode.Password)
        widget.setContextMenuPolicy(Qt.ContextMenuPolicy.NoContextMenu)
    widget.setText(value)
    return widget


def choice(name: str, values: list[str], index: int = 0) -> QComboBox:
    widget = QComboBox()
    widget.setObjectName(name)
    widget.setSizeAdjustPolicy(QComboBox.SizeAdjustPolicy.AdjustToMinimumContentsLengthWithIcon)
    widget.setMinimumContentsLength(8)
    widget.addItems(values)
    widget.setCurrentIndex(index)
    return widget


def field(parent: QBoxLayout, title: str, widget: QWidget) -> QLabel:
    text = label(title, "field")
    text.setBuddy(widget)
    widget.setAccessibleName(title)
    group = QVBoxLayout()
    group.setSpacing(6)
    group.addWidget(text)
    group.addWidget(widget)
    parent.addLayout(group)
    return text


def row(*items: QWidget) -> QHBoxLayout:
    group = QHBoxLayout()
    group.setSpacing(10)
    for widget in items:
        group.addWidget(widget)
    return group


class CodeView(QPlainTextEdit):
    """Selectable verbatim data with visual wrap, including long checksums."""

    def __init__(self, text: str):
        super().__init__()
        self.setReadOnly(True)
        self.setObjectName("code")
        self.setMinimumWidth(80)
        self.setWordWrapMode(QTextOption.WrapMode.WrapAtWordBoundaryOrAnywhere)
        self.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self.setVerticalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self.textChanged.connect(self.fit)
        self.setPlainText(text)

    def fit(self):
        lines = max(1, int(self.document().size().height()))
        self.setFixedHeight(min(240, lines * (self.fontMetrics().lineSpacing() + 2) + 32))

    def resizeEvent(self, event: QResizeEvent):
        super().resizeEvent(event)
        self.fit()


def notice(parent: QBoxLayout, text: str, kind: str = "note"):
    if kind == "code":
        data = CodeView(text)
        parent.addWidget(data)
        return data
    view = label(text, kind, True)
    view.setMargin(12)
    parent.addWidget(view)
    return view
