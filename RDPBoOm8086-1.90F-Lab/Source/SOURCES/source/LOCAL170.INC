; Local decision for the visible, relayed LAN text dialog only.
; Some applications drain BIOS words before INT 16h can report them.
; The AT BIOS offers a keyboard notification before adding a word.
; No raw port access, key history, external output or remote input here.
leOld:
    dw 0,0
leState:
    db 0
; 0 off, 1 waiting, 2 early F10, 3 armed F10 down, 4 released, 5 Esc.
leOpen:
%ifdef APP170F
    cmp byte [pfActive], 1
    je short pfInstall
%endif
    ; Only ltWork can have a nonzero relay flag at popReady.
    mov al, [popAudio]
    cmp al, [ldRelayed]
    jae short leReturn
%ifdef APP170F
pfInstall:
%endif
    cmp word [leOld+2], 0
    jne short leReturn
    pushf
    cli
    xor ax, ax
    mov es, ax
%ifdef APP170F
    ; The initial draw ran with IRQs enabled. Do not let a queued
    ; key slip between the final empty check and publishing INT 15h.
    cmp byte [pfActive], 0
    je short pfCanInstall
    mov ax, [es:1050]
    cmp ax, [es:1052]
    jne short leExit
pfCanInstall:
%endif
    mov di, 84
    mov ax, [es:di+2]
    or ax, ax
    je short leExit
    mov [leOld+2], ax
    mov ax, leLocal
    xchg ax, [es:di]
    mov [leOld], ax
    mov [es:di+2], cs
    inc byte [leState]
    jmp short leExit
leClose:
    cmp byte [leState], 0
    je short leReturn
    pushf
    cli
    xor ax, ax
    mov es, ax
    xchg al, [leState]
    mov di, 84
    mov bx, cs
    cmp [es:di+2], bx
    jne short leLost
    cmp word [es:di], leLocal
    jne short leLost
    mov si, leOld
    cld
    movsw
    movsw
    mov [leOld+2], es
    cmp al, 5
    jne short leExit
leLost:
    mov byte [vwVote], 0
leExit:
    push cs
    pop es
    popf
leReturn:
    ret
leLocal:
    pushf
    cli
    jae short leChain
    cmp ah, 0x4f
    jne short leChain
    cmp al, 1
    je short leIRQ
    cmp al, 0x44
    je short leIRQ
    cmp al, 0xc4
    jne short leChain
leIRQ:
%ifdef APP170G
    cmp byte [cs:pfActive], 2
    je short leChain
%endif
    cmp byte [cs:leState], 0
    je short leChain
    push ax
    push dx
    call ltPicFree
    test ah, 2
    pop dx
    pop ax
    jne short leChoose
leChain:
    popf
    jmp far [cs:leOld]
leChoose:
    push bx
    mov bx, leState
    push ds
    push cs
    pop ds
%ifdef APP170F
    ; Only validated local INT 15h/4Fh events reach this point. A local
    ; vote can never send READY or access video on the keyboard stack.
    cmp byte [pfActive], 1
    jne short pfDemoKey
    push ax
    push cx
    push dx
    ; A make racing the first armed repaint still belongs to WAIT.
    cmp al, 0x44
    jne short pfEvent
    cmp byte [popArmed], 0
    jne short pfEvent
    cmp byte [psState], 2
    jne short pfEvent
    dec byte [psState]
pfEvent:
    mov ah, 15
    call psStep
    pop dx
    pop cx
    pop ax
    jmp short leTake
pfDemoKey:
%endif
    cmp al, 1
    jne short leButton
    mov byte [bx], 5
    jmp short leTake
leButton:
    cmp al, 0x44
    jne short leUp
    cmp byte [bx], 1
    jne short leTake
    inc byte [bx]
    cmp byte [popArmed], 0
    je short leTake
    jmp short leNext
leUp:
    cmp byte [bx], 2
    jne short leReady
    dec byte [bx]
    jmp short leTake
leReady:
    cmp byte [bx], 3
    jne short leTake
leNext:
    inc byte [bx]
leTake:
    pop ds
    pop bx
    popf
    push bp
    mov bp, sp
    and byte [bp+6], 254
    pop bp
    iret
