; Local 8086 pulse lab for the RAM140 link. The public entry and private
; state have the same contract as PULSE.INC. No installed hook or I/O path.
; AL = 0 none, 1 request, 2 F10 down, 3 F10 up, 4 Esc, 5 abort, 6 other.
; DI addresses last[4], held, result, state. All calls are serialized.
; popTick in audio mode, toneStop, benchNow, popPair preserve DI.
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
    mov di, pulseLast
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
    ; Hold state survives prompts. Collapse duplicate edges to no event.
    cmp al, 2
    jb short pulseCheck
    cmp al, 3
    ja short pulseCheck
    mov ah, 3
    sub ah, al
    cmp [di+4], ah
    jne short pulseLatch
    xor al, al
pulseLatch:
    mov [di+4], ah
pulseCheck:
    cmp byte [di+6], 0
    jne short pulseRunning
    cmp al, 1
    je short pulseBegin
    ret

pulseBegin:
    call popGate
    je short pulseFree
    mov byte [di+5], 5
    ret
pulseFree:
    ; Each pair is contiguous: busy and own, armed and audio,
    ; result and state. The initial state is waiting with no result.
    xor ax, ax
    mov [toneNext], ax
    mov [toneBusy], ax
    mov ah, 1
    mov [popArmed], ax
    mov [di+5], ax
    mov word [popUnlock], 22
    mov word [toneSeq], toneRequest
    call benchNow
    mov [di], ax
    mov [di+2], dx
pulseRestart:
    call popClock
    call popTick
    jb short pulseConflict
    ret

pulseRunning:
    cmp al, 5
    je short pulseAbort
    mov cl, al
    ; Bound the absolute time gap before publishing the new timestamp.
    call benchNow
    mov bx, ax
    mov si, dx
    sub ax, [di]
    sbb dx, [di+2]
    jne short pulseAbort
    cmp ax, 1
    ja short pulseAbort
    mov [di], bx
    mov [di+2], si
    call popTick
    jb short pulseConflict
    cmp byte [di+6], 2
    je short pulseFeedback
    cmp ax, 546
    jae short pulseExpired
    cmp cl, 4
    je short pulseDecline
    cmp cl, 6
    jne short pulseKey
    jmp near popForget
pulseKey:
    cmp cl, 2
    jne short pulseBack
    mov ax, 0x4400
    call popPair
    jb short pulseBack
    mov al, 1
    mov si, toneYes
    jmp short pulseRespond
pulseExpired:
    mov al, 3
    jmp short pulseNo
pulseDecline:
    mov al, 2
pulseNo:
    mov si, toneNo
pulseRespond:
    mov ah, 2
    mov [di+5], ax
    call toneStop
    mov [toneSeq], si
    xor ax, ax
    mov [toneNext], ax
    jmp short pulseRestart

pulseFeedback:
    cmp ax, 16
    jae short pulseFinish
pulseBack:
    ret
pulseAbort:
    mov al, 4
    jmp short pulseReason
pulseConflict:
    cmp word [popBudget], 0
    je short pulseAbort
    mov al, 5
pulseReason:
    mov [di+5], al
pulseFinish:
    call toneStop
    xor ax, ax
    mov [toneSeq], ax
    mov [di+6], al
    mov [popArmed], al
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
