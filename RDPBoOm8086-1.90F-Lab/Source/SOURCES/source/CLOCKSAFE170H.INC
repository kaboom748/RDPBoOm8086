; Experimental IRQ0 fallback, linked only in the 1.70H candidate.
; External: ltPrior, lanTicks, ltLastTick, idleLock, driverBusy,
; csClockStep (one private tick/local modifier visit), csLanPump.
;
; A single outer IRQ owns the resident snapshots. Nested IRQ0 entries
; chain to the original handler directly; the outer visit reconciles
; their combined BDA and private-clock deltas after the handler returns.
; The original handler owns BIOS/INT1C and EOI. Inference never accesses
; the PIT or DOS; csLanPump retains the existing PIC in-service check.
; At most four BIOS ticks are inferred; larger or implausible changes
; set a diagnostic flag and produce no inferred clock ticks.
csActive:
    db 0
csUncertain:
    db 0
csBdaLow:
    dw 0
csBdaHigh:
    dw 0
csLanLow:
    dw 0
csLanHigh:
    dw 0
csSafeTick:
%ifdef APP190
    pushf
    cmp byte [cs:trMode], 5
    jne short trTick
    popf
    jmp far [cs:ltPrior]
trTick:
    popf
%endif
%ifdef APP170I
    push bx
    mov bx, dg08
    call dgCount
    pop bx
%endif
    ; IRQ entry has IF clear. Restore its flags before chaining prior.
    pushf
    cmp byte [cs:csActive], 0
    je short csOuter
    popf
    jmp far [cs:ltPrior]
csOuter:
    mov byte [cs:csActive], 1
    popf
    push ax
    push es
    mov ax, [cs:lanTicks]
    mov [cs:csLanLow], ax
    mov ax, [cs:lanTicks+2]
    mov [cs:csLanHigh], ax
    mov ax, 0x40
    mov es, ax
    mov ax, [es:108]
    mov [cs:csBdaLow], ax
    mov ax, [es:110]
    mov [cs:csBdaHigh], ax
    pop es
    pop ax
    pushf
    call far [cs:ltPrior]
    cli
    ; Preserve the registers returned by the previous handler.
    push ax
    push bx
    push cx
    push dx
    push si
    push di
    push bp
    push es
    mov ax, 0x40
    mov es, ax
    mov ax, [es:108]
    mov dx, [es:110]
    mov bx, [cs:csBdaLow]
    mov cx, [cs:csBdaHigh]
    cmp dx, 24
    jb short csNewOK
    jne short csBadA
    cmp ax, 176
    jb short csNewOK
csBadA:
    jmp near csUnknown
csNewOK:
    cmp cx, 24
    jb short csOldOK
    jne short csBadB
    cmp bx, 176
    jb short csOldOK
csBadB:
    jmp near csUnknown
csOldOK:
    ; BDA delta with the standard daily wrap at 0x1800B0.
    cmp dx, cx
    jb short csMidnight
    jne short csSubtract
    cmp ax, bx
    jae short csSubtract
csMidnight:
    add ax, 176
    adc dx, 24
csSubtract:
    sub ax, bx
    sbb dx, cx
    mov bx, [cs:lanTicks]
    mov cx, [cs:lanTicks+2]
    sub bx, [cs:csLanLow]
    sbb cx, [cs:csLanHigh]
    ; A long but fully relayed nested sequence needs no inference.
    cmp dx, cx
    jne short ceMismatch
    cmp ax, bx
    je short csNoInfer
ceMismatch:
    or dx, dx
    jne short csUnknown
    cmp ax, 4
    ja short csUnknown
    or cx, cx
    jne short csUnknown
    cmp bx, 4
    ja short csUnknown
    cmp ax, bx
    jb short csUnknown
    sub ax, bx
    mov cx, ax
csInfer:
    push cx
    call csClockStep
    pop cx
    loop csInfer
    jmp short csNoInfer
csUnknown:
    mov byte [cs:csUncertain], 1
csNoInfer:
    ; The aggregate is complete while IF is still clear. Release the
    ; single snapshot before any later service may re-enable IRQs.
    mov byte [cs:csActive], 0
%ifdef OPT190F
    cmp word [cs:driverBusy], 0
%else
    cmp byte [cs:idleLock], 0
    jne short csExit
    cmp byte [cs:driverBusy], 0
%endif
    jne short csExit
    mov ax, [cs:lanTicks]
    cmp ax, [cs:ltLastTick]
    je short csExit
    mov [cs:ltLastTick], ax
    call csLanPump
csExit:
    pop es
    pop bp
    pop di
    pop si
    pop dx
    pop cx
    pop bx
    pop ax
    iret
