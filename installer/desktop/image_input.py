"""Select one local OS file. A drop only changes the selection, never the source."""

from collections.abc import Callable
from pathlib import Path

from PySide6.QtCore import QMimeData, Qt
from PySide6.QtGui import QDragEnterEvent, QDragLeaveEvent, QDragMoveEvent, QDropEvent
from PySide6.QtWidgets import QPushButton

COPY = Qt.DropAction.CopyAction


def selected_file(data: QMimeData) -> Path | None:
    urls = data.urls()
    if len(urls) != 1:
        return None
    url = urls[0]
    # Qt also calls remote file://host URLs local. Reject them before any I/O.
    if (
        not url.isValid()
        or not url.isLocalFile()
        or url.authority()
        or url.hasQuery()
        or url.hasFragment()
    ):
        return None
    name = url.toLocalFile()
    if (
        name.startswith(("//", "\\"))
        or any(ord(char) < 32 or ord(char) == 127 for char in name)
        or not name.lower().endswith((".img", ".img.xz"))
    ):
        return None
    path = Path(name)
    if not path.is_absolute() or ":" in name[len(path.drive) :] or ".." in path.parts:
        return None
    # Regular-file status, size and digest are checked in the worker after Create image.
    return path


class ImageInput(QPushButton):
    def __init__(self, browse: Callable[[], None], select: Callable[[Path], None]):
        super().__init__()
        self.setObjectName("chooseOs")
        self.setAcceptDrops(True)
        self.setMinimumHeight(38)
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.clicked.connect(lambda _: browse())
        self.select = select

    def appearance(self, key: str, enabled: bool):
        self.setProperty(key, enabled)
        self.style().unpolish(self)
        self.style().polish(self)

    def offer(self, event: QDropEvent) -> Path | None:
        if self.isEnabled() and event.possibleActions() & COPY:
            path = selected_file(event.mimeData())
            if path:
                event.setDropAction(COPY)
                event.accept()
                return path
        event.ignore()
        return None

    def dragEnterEvent(self, event: QDragEnterEvent):
        self.appearance("hovered", self.offer(event) is not None)

    def dragMoveEvent(self, event: QDragMoveEvent):
        self.offer(event)

    def dragLeaveEvent(self, event: QDragLeaveEvent):
        self.appearance("hovered", False)
        event.accept()

    def dropEvent(self, event: QDropEvent):
        self.appearance("hovered", False)
        path = self.offer(event)
        if path:
            self.select(path)
