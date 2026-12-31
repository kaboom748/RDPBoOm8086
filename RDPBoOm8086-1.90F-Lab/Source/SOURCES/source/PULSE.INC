; 1.35 lab only. Called explicitly in the guest by pulse-sim.js. No
; installed entry point, IRQ, device command, real keyboard or connection.
; AL is one synthetic event, not a scancode. All registers are preserved.
; 0 no event   1 request   2 F10 down   3 F10 up   4 Esc   5 abort   6 other
; State   0 idle   1 waiting   2 feedback
; Result  0 none   1 demo accepted   2 declined   3 expired   4 aborted
;         5 speaker unavailable
; A caller supplies each timer step, including when the game skips DOS idle.
; All calls are serialized with the 1.34 foreground demo in this experiment.
pulseStep:
    pushf
    push ax
    push bx
    push cx
    push dx
    push si
    push di
    push ds
    push cs
    pop ds
    cld
    mov cl, al
    call pulseDispatch
    pop ds
    pop di
    pop si
    pop dx
    pop cx
    pop bx
    pop ax
    popf
    ret

pulseDispatch:
    ; Remember a held key across prompts. A repeat is never a second tap.
    cmp cl, 3
    jne short pulseDown
    mov byte [pulseHeld], 0
    jmp short pulseCheck
pulseDown:
    cmp cl, 2
    jne short pulseCheck
    cmp byte [pulseHeld], 0
    je short pulseLatch
    xor cl, cl
pulseLatch:
    mov byte [pulseHeld], 1
pulseCheck:
    cmp byte [pulseState], 0
    jne short pulseRunning
    cmp cl, 1
    je short pulseBegin
    ret

pulseBegin:
    ; No work with an occupied speaker. Reject a request that cannot be
    ; announced. The port check is repeated by toneStep before playing.
    call popGate
    je short pulseFree
    mov byte [pulseResult], 5
    ret
pulseFree:
    xor ax, ax
    mov [pulseResult], al
    mov [popArmed], al
    mov [toneNext], ax
    ; toneBusy and toneOwn are adjacent bytes in BEEP.INC.
    mov [toneBusy], ax
    mov byte [popAudio], 1
    mov word [popUnlock], 22
    mov byte [pulseState], 1
    mov word [toneSeq], toneRequest
    call benchNow
    mov [pulseLast], ax
    mov [pulseLast+2], dx
    jmp near pulseRestart

pulseRunning:
    cmp cl, 5
    je short pulseAbort
    ; Reject an unobserved interval. A stale answer must not be replayed
    ; after the game stops yielding or the service loses its clock.
    call benchNow
    mov bx, ax
    mov si, dx
    sub ax, [pulseLast]
    sbb dx, [pulseLast+2]
    jne short pulseAbort
    cmp ax, 1
    ja short pulseAbort
    mov [pulseLast], bx
    mov [pulseLast+2], si
    call popTick
    jb short pulseConflict
    cmp byte [pulseState], 2
    je short pulseFeedback
    cmp ax, 546
    jae short pulseExpired
    cmp cl, 4
    je short pulseDecline
    cmp cl, 6
    jne short pulseKey
    mov byte [popArmed], 0
    ret
pulseKey:
    cmp cl, 2
    jne short pulseBack
    mov ax, 0x4400
    call popPair
    jb short pulseBack
    mov al, 1
    mov di, toneYes
    jmp short pulseRespond
pulseFeedback:
    cmp ax, 16
    jae short pulseFinish
pulseBack:
    ret
pulseAbort:
    mov byte [pulseResult], 4
    jmp short pulseFinish
pulseConflict:
    ; Repeated calls at a fixed tick exhaust the shared clock watchdog.
    ; Distinguish that abort from a change of speaker ownership.
    cmp word [popBudget], 0
    je short pulseAbort
    mov byte [pulseResult], 5
pulseFinish:
    call toneStop
    xor ax, ax
    mov [toneSeq], ax
    mov [pulseState], al
    mov [popArmed], al
    ret
pulseExpired:
    mov al, 3
    jmp short pulseNo
pulseDecline:
    mov al, 2
pulseNo:
    mov di, toneNo
pulseRespond:
    mov [pulseResult], al
    mov byte [pulseState], 2
    call toneStop
    mov [toneSeq], di
    mov word [toneNext], 0
pulseRestart:
    call popClock
    call popTick
    jb short pulseConflict
    ret

pulseLast:
    dw 0,0
pulseHeld:
    db 0
pulseResult:
    db 0
pulseState:
    db 0
pulseEnd:
