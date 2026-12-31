; Reserve a bounded keyboard opportunity only at an acknowledged frame
; boundary where a new frame is due. Called from the serialized timer
; path with DS=CS; no DOS, BIOS, network or I/O calls are made here.
; CF set means hold the new frame; CF clear means normal video progress.
kaBudget:
    db 0
kaHold:
    push ax
    cmp byte [rkMode], 2
    jne short kaPass
    mov ax, [rkWord]
    or ax, ax
    je short kaPass
    ; FE/FF are mouse or lock controls, not ordinary keyboard words.
    cmp ah, 254
    jae short kaPass
    cmp byte [agExpired], 0
    jne short kaPass
    call mcAge
    jae short kaPass
    ; Repeated requests cannot renew the budget before video progresses.
    cmp byte [kaBudget], 4
    jae short kaPass
    inc byte [kaBudget]
    pop ax
    stc
    ret
kaPass:
    pop ax
    clc
    ret
