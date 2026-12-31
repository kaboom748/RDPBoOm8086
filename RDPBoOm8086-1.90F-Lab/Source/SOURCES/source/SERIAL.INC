; One logical COM number, two transports. No nested DOS file operations
; in a DOS character driver. The register path is only for known PC UARTs.
; serialMode = 2 * divisor + direct flag, bit 7 forces the BIOS.
serialReady:
    db 0
%ifdef APP190
    ; RDPBOOM keeps the base with the always-live dispatcher.
%else
serialBase:
    dw 0
%endif
serialAddr:
    dw 0
oldLcr:
    db 0
oldDll:
    db 0
oldDlm:
    db 0
biosFallback:
    call selectBiosSerial
biosOpen:
    mov dx, [uart]
    dec dx
    cmp dx, 3
    ja short serialStop
    cmp byte [serialReady], 1
    je short serialOK
    mov ax, 0x00e3
    int 0x14
    cmp ah, 0x80
    jae short serialStop
    mov byte [serialReady], 1
serialOK:
    clc
    ret
serialStop:
    stc
    ret
; Do not change a port with a live interrupt client, BREAK or DLAB.
serialOpen:
    mov dx, [serialBase]
    or dx, dx
    je short biosOpen
directOpen:
    add dx, 3
    in al, dx
    cmp al, 255
    je short biosFallback
    cmp al, 0x40
    jae short serialStop
    mov [oldLcr], al
%ifdef FULL155
    dec dx
    dec dx
    in al, dx
%else
    sub dx, 2
    in al, dx
%endif
    cmp al, 255
    je short biosFallback
    or al, al
    jne short serialStop
    add dx, 4
    mov ah, 0x60
    call waitLsr
    jne short biosFallback
    pushf
    cli
%ifdef FULL155
    dec dx
    dec dx
    mov al, 0x83
%else
    sub dx, 2
    mov al, 0x83
%endif
    out dx, al
    in al, dx
    cmp al, 0x83
    je short configure
    mov al, [oldLcr]
    out dx, al
    popf
    jmp short biosFallback
configure:
    sub dx, 3
    mov [serialAddr], dx
%ifdef FULL170
    in al, dx
    mov ah, al
    inc dx
    in al, dx
    xchg al, ah
    mov [oldDll], ax
%else
    in al, dx
    mov [oldDll], al
    inc dx
    in al, dx
    mov [oldDlm], al
%endif
    xor al, al
    out dx, al
    dec dx
    mov al, [serialMode]
    shr al, 1
    out dx, al
    add dx, 3
    mov al, 3
    out dx, al
    popf
    clc
    ret

; SI..DI. A partially transmitted frame is never replayed here.
serialWrite:
    mov bx, si
    mov dx, [serialAddr]
    or dx, dx
    jne short uartBegin
    mov dx, [uart]
    dec dx
biosWrite:
    mov al, [si]
    mov ah, 1
    int 0x14
    cmp ah, 0x80
    jae short writeFailed
    inc si
    cmp si, di
    jb short biosWrite
    jmp short frameDone
uartBegin:
    add dx, 5
uartLoop:
    mov ah, 0x20
    call waitLsr
    jne short uartTimeout
    sub dx, 5
    lodsb
    out dx, al
    add dx, 5
    cmp si, di
    jb short uartLoop
    mov ah, 0x60
    call waitLsr
    jne short uartTimeout
frameDone:
    call countBytes
    clc
    ret
uartTimeout:
    ; If the UART failed after the first byte, change transport only
    ; at a subsequent frame boundary. No blind replay.
    call serialClose
    call selectBiosSerial
    cmp si, bx
    jne short writeFailed
%ifdef STREAM141
    ; A row or footer begins mid-frame. Even when this range sent zero
    ; bytes, the header already used the original rate. Only fall back
    ; on the *next* frame. Old inventory/log ranges precede txTail.
    cmp si, txTail
    jae short writeFailed
%endif
    call biosOpen
    jb short writeFailed
    jmp short serialWrite
writeFailed:
    call countBytes
    stc
    ret
selectBiosSerial:
    mov byte [serialMode], 24
    mov word [serialBase], 0
    ret
countBytes:
    mov ax, si
    sub ax, bx
    add [sentBytes], ax
    adc word [sentBytes+2], 0
    ret

serialClose:
%ifdef FULL170
    xor dx, dx
    xchg dx, [serialAddr]
    or dx, dx
    je short serialClosed
%else
    mov dx, [serialAddr]
    or dx, dx
    je short serialClosed
%endif
    pushf
    cli
%ifdef FULL170
    push dx
    add dx, 3
    mov al, 0x83
    out dx, al
    pop dx
%else
    add dx, 3
    mov al, 0x83
    out dx, al
    sub dx, 3
%endif
%ifdef FULL170
    mov ax, [oldDll]
    out dx, al
    inc dx
    mov al, ah
    out dx, al
%else
    mov al, [oldDll]
    out dx, al
    inc dx
    mov al, [oldDlm]
    out dx, al
%endif
%ifdef FULL155
    inc dx
    inc dx
    mov al, [oldLcr]
%else
    add dx, 2
    mov al, [oldLcr]
%endif
    out dx, al
    popf
%ifdef FULL170
    ; The entry exchange cleared serialAddr.
%else
    mov word [serialAddr], 0
%endif
serialClosed:
    ret
waitLsr:
    mov cx, 0x4000
pollLsr:
    in al, dx
    cmp al, 255
    je short floating
    and al, ah
    cmp al, ah
    je short waited
    loop pollLsr
waited:
    ret
floating:
    or al, al
    ret
