; DS=CS, IF=0. The original handler has already reported BX,CX,DX.
; Both the press and destination need a fresh physical sample. No
; movement is requested until a DOS program has read the press.
    push si
    push di
    call mtCheck
    jne short mtAbort
    call mcStationary
    jne short mtAbort
    cmp byte [rmX+1], 128
    jb short mtConsume
    cmp byte [rmY+1], 128
    jae short mtConsume
    ; A second owner above us has priority even at the source.
    call mtOwner
    jne short mtAbort
    and byte [rmX+1], 127
    or bl, 1
    jmp short mtEnd
mtAbort:
    call mcCancel
    jmp short mtEnd
mtConsume:
    call mcCancel
    cmp byte [mcBlocked], 0
    jne short mtEnd
    cmp byte [rmY+1], 128
    jb short mtMove
    or bl, [rmX]
    jmp short mtRead
mtMove:
    ; Restore the real driver before requesting the position. Keep the
    ; caller registers independent of the driver's undocumented outputs.
    push bx
    push cx
    push dx
    push bp
    push ds
    mov cx, [rmX]
    mov dx, [rmY]
    mov ax, 4
    int 0x33
    cli
    pop ds
    xor ax, ax
    mov es, ax
    mov di, mcOld
    dec di
    dec di
    call mcDriver
    jne short mtReplaced
    mov ax, 3
    mov bx, 65535
    push ds
    int 0x33
    cli
    pop ds
    inc bx
    je short mtReplaced
    dec bx
    pop bp
    add sp, 6
    call vwModifiers
    call mtCheck
    jne short mtEnd
    call mcAge
    jae short mtEnd
    mov al, bl
    and al, 7
    jne short mtEnd
    or bl, 1
mtRead:
    mov byte [mcStatus], 32
mtEnd:
    pop di
    pop si
    jmp short mcReturn
mtReplaced:
    ; The device changed during AX=4. Never call its replacement.
    pop bp
    pop dx
    pop cx
    pop bx
    jmp short mtEnd
mtCheck:
    cmp word [vwState], 3
    jne short mtBad
    mov si, tdSource
    jmp near vtBDA
mtBad:
    ret
mtOwner:
    xor ax, ax
    mov es, ax
    mov ax, cs
    cmp [es:206], ax
    jne short mtBad
    cmp word [es:204], mcButton
    ret
