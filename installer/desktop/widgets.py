"""Shared widgets, catalog loading and background operation boundary."""

import json
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path
from typing import Any

from PySide6.QtCore import QEvent, QObject, Qt, QThread, Signal
from PySide6.QtGui import QIcon, QResizeEvent, QTextOption
from PySide6.QtWidgets import (
    QApplication,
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


class LocalPath(QWidget):
    """Keep long file names readable while retaining the exact selected path."""

    changed = Signal()

    def __init__(self, name: str, title: str, copy: str, copied: str):
        super().__init__()
        self.path: Path | None = None
        self.entry = edit(name)
        self.entry.setReadOnly(True)
        self.entry.setMaxLength(32767)
        self.entry.installEventFilter(self)
        self.entry.setAccessibleName(title)
        self.copy_text = copy
        self.copied = copied
        self.copy_button = button(copy, name + "Copy", self.copy_path)
        self.copy_button.setAccessibleName(copy + " · " + title)
        self.copy_button.setEnabled(False)
        layout = row(self.entry, self.copy_button)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setStretch(0, 1)
        self.setLayout(layout)
        self.setFocusProxy(self.entry)

    def choose(self, path: Path | None):
        self.path = path
        full = str(path) if path else ""
        self.copy_button.setEnabled(bool(path))
        self.copy_button.setText(self.copy_text)
        self.entry.setToolTip(full)
        self.entry.setAccessibleDescription(full)
        self.refresh()
        self.changed.emit()

    def refresh(self):
        path = self.path
        name = (path.name or str(path)) if path else ""
        text = self.entry.fontMetrics().elidedText(
            name, Qt.TextElideMode.ElideMiddle, max(32, self.entry.width() - 38)
        )
        self.entry.setText(str(path) if path and self.entry.hasFocus() else text)
        self.entry.setCursorPosition(0)

    def eventFilter(self, watched: QObject, event: QEvent) -> bool:
        if watched is self.entry and event.type() in (QEvent.Type.FocusIn, QEvent.Type.FocusOut):
            self.refresh()
        return super().eventFilter(watched, event)

    def resizeEvent(self, event: QResizeEvent):
        super().resizeEvent(event)
        self.refresh()

    def copy_path(self):
        if self.path:
            QApplication.clipboard().setText(str(self.path))
            self.copy_button.setText(self.copied)


def grouped_value(value: str) -> str:
    prefix, separator, code = value.partition(":")
    if not separator:
        code = value
    parts = [code[offset : offset + 4] for offset in range(0, len(code), 4)]
    split = (len(parts) + 1) // 2
    if len(parts) <= 8:
        return (prefix + ": " if separator else "") + " ".join(parts)
    left = prefix + ": " if separator else ""
    return left + " ".join(parts[:split]) + "\n" + " " * len(left) + " ".join(parts[split:])


class CheckValue(QWidget):
    """Group a fingerprint visually. Only copy the original ungrouped value."""

    def __init__(self, name: str, copy: str, copied: str):
        super().__init__()
        self.value = ""
        self.copy_text = copy
        self.copied = copied
        self.caption = label("", "field")
        self.copy_button = button(copy, name + "Copy", self.copy_value)
        self.view = label("", "fingerprint")
        self.view.setMargin(10)
        group = QVBoxLayout(self)
        group.setSpacing(6)
        group.setContentsMargins(0, 0, 0, 0)
        header = row(self.caption, self.copy_button)
        header.setStretch(0, 1)
        group.addLayout(header)
        group.addWidget(self.view)

    def show_value(self, caption: str, value: str):
        self.value = value
        self.caption.setText(caption)
        self.view.setText(grouped_value(value))
        self.view.setAccessibleName(value)
        self.copy_button.setText(self.copy_text)
        self.copy_button.setAccessibleName(self.copy_text + " · " + caption)
        self.show()

    def copy_value(self):
        QApplication.clipboard().setText(self.value)
        self.copy_button.setText(self.copied)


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
