; Sticky request expiry, independent of TCP availability.
; Called by csClockStep immediately after its private 32-bit increment.
; Preserves all registers and flags; uses no DOS, BIOS, I/O ports or network.
; A receipt FE01 does not start a new deadline. An armed mouse click
; remains the same request even after rkWord has been consumed.
agExpired:
    db 0
agTick:
    pushf
    push ax
    push ds
    push cs
    pop ds
    cmp byte [lanWeb], 1
    jne short agEnd
    cmp byte [agExpired], 0
    jne short agEnd
    cmp word [rkWord], 0
    je short agArmed
    cmp word [rkWord], 0xfe01
    jne short agActive
agArmed:
    cmp byte [mcStatus], 64
    jne short agEnd
agActive:
    call mcAge
    jb short agEnd
    mov byte [agExpired], 1
agEnd:
    pop ds
    pop ax
    popf
    ret
