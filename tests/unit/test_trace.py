import time

from openlaserpi.transport.trace import LIMIT, Trace


def test_ring_and_copies_are_bounded_and_independent():
    trace = Trace()
    trace.sent("G0X5S0", 8)
    trace.finish("ok")
    first = trace.snapshot()
    assert first[0].line == 8 and first[0].durationUs is not None
    for i in range(LIMIT * 2):
        trace.sent(f"G1X{i}F400S0", i)
        trace.finish("ok")
    assert [r.line for r in trace.snapshot()] == list(range(LIMIT, LIMIT * 2))
    assert len(first) == 1 and first[0].command == "G0X5S0"


def test_repeated_status_sampling_keeps_transitions_and_pending_commands_separate():
    log = Trace()
    at = time.monotonic_ns() - 16_000_000_000
    log.status("Idle", at)
    log.status("Idle", at + 200_000_000)
    log.sent("G4 P0.01", None)
    log.status("Idle", at + 15_000_000_000)
    log.status("Run", at + 15_100_000_000)
    log.finish("ok")
    assert [(r.command, r.reply) for r in log.snapshot()] == [
        ("?", "Idle"),
        ("?", "Idle"),
        ("?", "Run"),
        ("G4 P0.01", "ok"),
    ]


def test_async_controller_alarm_does_not_create_an_ack_or_latency():
    log = Trace()
    log.sent("G1X5F200S0", 16)
    log.incident("alarm", 3)
    log.finish("ok")
    log.incident("error", 20)
    interrupted, alarm, error = log.snapshot()
    assert (
        interrupted.line == 16 and interrupted.reply == "noReply" and interrupted.durationUs is None
    )
    assert not alarm.command and alarm.reply == "ALARM:3"
    assert not error.command and error.reply == "error:20"
