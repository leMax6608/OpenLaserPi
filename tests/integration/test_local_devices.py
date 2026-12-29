"""Check Linux header layout during development. No device file is accessed."""

import shutil
import subprocess
import sys

import pytest
from openlaserpi.safety import inputs as gpio
from openlaserpi.safety import local_key as key


@pytest.mark.skipif(
    sys.platform != "linux" or not shutil.which("cc"), reason="Linux headers and cc"
)
def test_local_input_formats_against_host_linux_headers(tmp_path):
    checks = {
        "sizeof(struct gpiochip_info)": gpio.CHIP_INFO.size,
        "sizeof(struct gpio_v2_line_request)": gpio.REQUEST.size,
        "sizeof(struct gpio_v2_line_values)": gpio.VALUES.size,
        "sizeof(struct gpio_v2_line_event)": gpio.EVENT.size,
        "offsetof(struct gpio_v2_line_request, num_lines)": gpio.REQUEST.size - 32,
        "offsetof(struct gpio_v2_line_request, config)": 288,
        "offsetof(struct gpio_v2_line_request, fd)": gpio.REQUEST.size - 4,
        "offsetof(struct gpio_v2_line_event, seqno)": 16,
        "GPIO_GET_CHIPINFO_IOCTL": gpio.GET_INFO,
        "GPIO_V2_GET_LINE_IOCTL": gpio.GET_LINES,
        "GPIO_V2_LINE_GET_VALUES_IOCTL": gpio.GET_VALUES,
        "GPIO_V2_LINE_FLAG_INPUT | GPIO_V2_LINE_FLAG_EDGE_RISING | GPIO_V2_LINE_FLAG_EDGE_FALLING | GPIO_V2_LINE_FLAG_BIAS_DISABLED": gpio.FLAGS,
        "sizeof(struct input_event)": key.EVENT.size,
        "EVIOCGID": key.DEVICE_ID,
        "EVIOCSCLOCKID": key.SET_CLOCK,
        "EVIOCSMASK": key.SET_MASK,
        f"EVIOCGBIT(EV_KEY,{key.KEY_MASK_BYTES})": key.KEY_BITS,
        f"EVIOCGKEY({key.KEY_MASK_BYTES})": key.KEY_STATE,
        "KEY_F8": 66,
        "KEY_ESC": 1,
        "BUS_USB": 3,
    }
    source = "#include <linux/gpio.h>\n#include <linux/input.h>\n#include <stddef.h>\n" + "".join(
        f'_Static_assert(({expr}) == {expected}UL, "{expr}");\n'
        for expr, expected in checks.items()
    )
    subprocess.run(
        ["cc", "-std=c11", "-Werror", "-fsyntax-only", "-x", "c", "-"],
        input=source,
        cwd=tmp_path,
        text=True,
        timeout=30,
        check=True,
    )
