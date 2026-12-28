/* OpenLaserPi's disposable simavr peer. No physical devices or network.
 * Standard input and output are the same private pseudo-terminal master.
 * The only data source is the pinned program in the temporary build folder.
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "sim_avr.h"
#include "avr_ioport.h"
#include "avr_uart.h"

static avr_t *board;
static avr_irq_t *uart;
static unsigned x_steps, y_steps, other_steps, pwm, compare_count;
static int model_compare, forwarding, virtual_output, virtual_xy;

static void require(int ok, const char *reason) {
    if (!ok) {
        fprintf(stderr, "GRBL fixture: %s\n", reason);
        exit(EXIT_FAILURE);
    }
}

static void transmit(struct avr_irq_t *irq, uint32_t value, void *arg) {
    (void)irq;
    (void)arg;
    if (forwarding)
        require(putchar(value & 255) != EOF, "serial write failed");
}

static void rising(struct avr_irq_t *irq, uint32_t value, void *count) {
    (void)irq;
    if (value & 1)
        ++*(unsigned *)count;
}

static void watch(char port, int pin, unsigned *counter) {
    avr_irq_t *signal = avr_io_getirq(board, AVR_IOCTL_IOPORT_GETIRQ(port), pin);
    require(signal != NULL, "missing virtual pin");
    avr_irq_register_notify(signal, rising, counter);
}

/* ATmega328P Timer1, CTC with no prescaler and OCR1A=0. simavr 1.8
 * misses the initial compare. Separate tests leave the clock unassisted
 * and require the host to report an incomplete execution. The motion and
 * program cases supply one peripheral event. Never patch flash, registers or RAM.
 */
static void first_compare(void) {
    enum { TIMSK1 = 0x6f, TCCR1A = 0x80, TCCR1B = 0x81, OCR1AL = 0x88, OCR1AH = 0x89 };
    if (!(board->data[TIMSK1] & 2) || board->data[TCCR1B] != 9 ||
        (board->data[TCCR1A] & 3) || board->data[OCR1AL] || board->data[OCR1AH])
        return;
    for (unsigned i = 0; i < board->interrupts.vector_count; ++i) {
        avr_int_vector_t *vector = board->interrupts.vector[i];
        if (vector->vector == 11) {
            require(avr_raise_interrupt(board, vector), "first compare was not accepted");
            ++compare_count;
            return;
        }
    }
    require(0, "missing compare vector");
}

static void advance(unsigned cycles) {
    avr_cycle_count_t end = board->cycle + cycles;
    while (board->cycle < end) {
        if (model_compare && !compare_count)
            first_compare();
        int state = avr_run(board);
        require(state != cpu_Done && state != cpu_Crashed, "board halted");
    }
    require(!other_steps && (virtual_xy || !y_steps) && (virtual_output || !pwm),
            "unexpected virtual output");
}

static void inject(const char *command, unsigned cycles) {
    for (const char *p = command; *p; ++p) {
        avr_raise_irq(uart, (unsigned char)*p);
        advance(1900);
    }
    advance(cycles);
    require(fflush(stdout) == 0, "failed to flush reply");
}

static void expect(const char *command, unsigned cycles) {
    /* Compare the complete host request against a fixed scenario before
     * placing any bytes in the UART. Advance one character at a time. */
    for (const char *p = command; *p; ++p) {
        int c = getchar();
        /* Periodic read-only polling can interleave with an outstanding ack. */
        while ((virtual_output || virtual_xy) && p == command && c == '?' && *p != '?') {
            inject("?", 250000);
            c = getchar();
        }
        require(c == (unsigned char)*p, "unexpected host request");
    }
    inject(command, cycles);
}

static void check_off(void) {
    avr_ioport_state_t state = {0};
    require(!avr_ioctl(board, AVR_IOCTL_IOPORT_GETSTATE('B'), &state), "missing port B");
    require(!(state.pin & (1 << 3)), "virtual PWM pin not low");
}

static void identify(void) {
    expect("?", 250000);
    expect("$I\n", 250000);
    expect("$N\n", 250000);
    expect("$$\n", 1200000);
    expect("$G\n", 250000);
    expect("$#\n", 1200000);
    expect("?", 250000);
}

static void start(void) {
    static uint8_t flash[32768];
    FILE *file = fopen("grbl.bin", "rb");
    require(file != NULL, "missing program");
    size_t size = fread(flash, 1, sizeof(flash), file);
    require(size == 29920 && feof(file) && !ferror(file), "incorrect program length");
    fclose(file);
    board = avr_make_mcu_by_name("atmega328p");
    require(board && !avr_init(board) && !board->gdb_port, "board initialization failed");
    board->log = LOG_NONE;
    board->frequency = 16000000;
    avr_loadcode(board, flash, size, 0);
    uint32_t flags = 0;
    require(!avr_ioctl(board, AVR_IOCTL_UART_SET_FLAGS('0'), &flags), "UART setup failed");
    uart = avr_io_getirq(board, AVR_IOCTL_UART_GETIRQ('0'), UART_IRQ_INPUT);
    avr_irq_t *out = avr_io_getirq(board, AVR_IOCTL_UART_GETIRQ('0'), UART_IRQ_OUTPUT);
    require(uart && out, "missing UART");
    avr_irq_register_notify(out, transmit, NULL);
    watch('B', 3, &pwm);
    watch('D', 2, &x_steps);
    watch('D', 3, &y_steps);
    watch('D', 4, &other_steps);
}

int main(int argc, char **argv) {
    alarm(45);
    require(argc == 2 && isatty(0) && isatty(1), "private PTY required");
    const char *mode = argv[1];
    int program = !strcmp(mode, "program");
    int frame = !strcmp(mode, "frame");
    model_compare = !strcmp(mode, "motion") || program || frame;
    start();
    forwarding = !strcmp(mode, "cold");
    /* Let GRBL initialize its own blank, in-memory EEPROM. */
    advance(20000000);
    /* Only the disposable CPU receives this fixture setup. Nothing is read
     * from the host, transferred over a serial device or persisted. */
    if (program || frame) {
        require(!forwarding, "unisolated setup");
        inject("$32=1\n", 3000000);
    }
    if (!forwarding) {
        forwarding = 1;
        avr_reset(board);
        advance(2000000);
    }
    require(!x_steps && !pwm, "unexpected startup output");
    fflush(stdout);
    const unsigned fast = 250000;
    const unsigned drain = 28000000;
    if (!strcmp(mode, "inspect")) {
        expect("?", fast);
        expect("$I\n", fast);
        expect("$$\n", 1200000);
        expect("$G\n", fast);
        expect("?", fast);
        expect("?", fast);
        require(!x_steps, "step during inspection");
    } else if (!strcmp(mode, "connect")) {
        identify();
        require(!x_steps, "step during controller qualification");
    } else if (frame) {
        identify();
        require(!x_steps && !y_steps && !pwm, "unexpected output during qualification");
        virtual_xy = 1;
        expect("G21G90G17G94G54\n", fast);
        expect("M5S0\n", fast);
        expect("G1X0.24Y0.32F300S0\n", 6000000);
        expect("G1X0.72Y0.32F300S0\n", 6000000);
        expect("G1X0.72Y0.64F300S0\n", 6000000);
        expect("G1X0.24Y0.64F300S0\n", 6000000);
        expect("G1X0.24Y0.32F300S0\n", 6000000);
        expect("M5S0\n", 8000000);
        expect("G4 P0.01\n", 5500000);
        expect("?", fast);
        require(x_steps == 300 && y_steps == 240, "wrong virtual XY frame");
        require(!pwm && compare_count == 1, "unexpected frame output");
        check_off();
        expect("$G\n", fast);
        expect("$#\n", 1200000);
        expect("?", fast);
        expect("G92X0Y0\n", fast);
        expect("$#\n", 1200000);
        expect("?", fast);
        require(x_steps == 300 && y_steps == 240 && !pwm, "virtual work zero moved axes");
        check_off();
    } else if (program) {
        identify();
        require(!x_steps && !pwm, "unexpected output during qualification");
        virtual_output = 1;
        expect("G21G90G17G94G54\n", fast);
        expect("M5S0\n", fast);
        expect("G0X1Y0S0\n", fast);
        expect("M4S0\n", 12000000);
        require(x_steps == 250 && !pwm, "unexpected virtual travel output");
        check_off();
        expect("G1X2Y0F300S250\n", fast);
        expect("M5S0\n", 12000000);
        require(x_steps == 500 && pwm > 0, "wrong virtual program output");
        check_off();
        unsigned off = pwm;
        expect("M2\n", fast);
        expect("M5S0\n", fast);
        expect("G4 P0.01\n", 1200000);
        expect("?", fast);
        expect("$G\n", fast);
        expect("$#\n", 1200000);
        expect("?", fast);
        require(x_steps == 500 && pwm == off && compare_count == 1, "unexpected output after M5");
        check_off();
    } else if (!strcmp(mode, "invalid")) {
        expect("G99\n", fast);
        require(!x_steps, "step on invalid input");
    } else if (!strcmp(mode, "syntax") || !strcmp(mode, "circle")) {
        expect("$C\n", fast);
        expect("?", fast);
        if (!strcmp(mode, "syntax")) {
            /* The exact preflighted Studio fixture, in firmware check mode only. */
            static const char *blocks[] = {
                "G21G90G17G94G54", "M5S0", "G0X5Y6S0", "M4S0", "G1X7Y6F600S300",
                "G1X7Y10F600S300", "G1X5Y10F600S300", "G1X5Y6F600S300", "M5S0",
                "G0X14Y12S0", "M4S0", "G1X10Y10F1500S80", "M5S0", "M5S0", "M9", "M2"
            };
            for (size_t i = 0; i < sizeof(blocks) / sizeof(*blocks); ++i) {
                char line[80];
                int count = snprintf(line, sizeof(line), "%s\n", blocks[i]);
                require(count > 0 && count < sizeof(line), "fixture size");
                expect(line, fast);
            }
        } else {
            expect("G21G90G0X40Y20\n", fast);
            expect("G3I-10J0F600\n", fast);
            expect("G3X40Y20I-10J0F600\n", 8000000);
        }
        expect("?", fast);
        require(!x_steps && !compare_count, "execution during syntax check");
    } else if (!strcmp(mode, "stall") || model_compare) {
        expect("?", fast);
        expect("G21 G90 M5 S0\n", fast);
        expect("G1 X1 F300\n", fast);
        expect("?", fast);
        require(x_steps < 250, "first line already drained");
        expect("G4 P0.01\n", drain);
        expect("?", fast);
        if (model_compare) {
            require(x_steps == 250, "wrong X step count");
            expect("M2\n", fast);
            expect("?", fast);
            expect("G1 X6 F300\n", fast);
            expect("?", fast);
            expect("!", fast);
            expect("?", 7000000);
            expect("?", fast);
            require(x_steps > 250 && x_steps < 1500, "did not hold partway");
            expect("~", fast);
            expect("?", fast);
            expect("G4 P0.01\n", drain);
            expect("?", fast);
            require(x_steps == 1500 && compare_count == 1, "wrong final pulse count");
            expect("G1 X10 F150\n", fast);
            expect("?", fast);
        } else {
            require(!x_steps && !compare_count, "expected the unassisted timer stall");
        }
        expect("\x18", 16000000);
    } else {
        require(!strcmp(mode, "cold"), "unexpected scenario");
    }
    avr_terminate(board);
    fprintf(stderr, "%s: X=%u, Y=%u, Z=%u, PWM=%u, synthetic compares=%u\n",
            mode, x_steps, y_steps, other_steps, pwm, compare_count);
    return 0;
}
