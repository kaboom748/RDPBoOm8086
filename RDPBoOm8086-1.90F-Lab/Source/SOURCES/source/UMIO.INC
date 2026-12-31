; Foreground /MAJ handshake. Only the DOS caller arms this interface.
; The idle poller never writes files or calls the companion program.
; IOCTL 4403h U122 starts, X122 stops. 4402h reads zero or 512 bytes.
; Only available in the resident /WEB profile with a key and an address.
; benchIO already checked that DI+CX ends in this segment, with
; DI the request offset and CX the full transfer length on both paths.
umIO:
    mov dx, [es:bx+16]
    cmp al, 3
    je short umRead
    cmp cx, 4
    jne short umBad
    push es
    mov es, dx
    mov ax, [es:di]
    mov cx, [es:di+2]
    pop es
    cmp cx, 0x3232
    jne short umBad
    cmp ax, 0x3158
    je short umRelease
    cmp ax, 0x3155
    jne short umBad
    cmp byte [wsKeyText], 0
    je short umBad
    cmp byte [lanIP], 0
    je short umBad
    cmp byte [tcpState], 2
    ja short umBad
    cmp byte [umMode], 0
    jne short umBad
%ifdef FULL170
    inc byte [umMode]
%else
    mov byte [umMode], 1
%endif
    jmp short umTouch
%ifdef FULL155
umRelease:
    xor ax, ax
    cmp byte [umMode], 2
    jb short umClear
    mov [tcpState], al
umClear:
    mov [umMode], al
    ret
%else
umRelease:
    cmp byte [umMode], 2
    jb short umClear
    mov byte [tcpState], 0
umClear:
    mov byte [umMode], 0
    ret
%endif
umBad:
    jmp near ioBad
umRead:
    cmp cx, 512
    jne short umBad
    mov al, [umMode]
    or al, al
    je short umBad
    cmp al, 3
    je short umHaveBlock
    mov word [es:bx+18], 0
    jmp short umTouch
umHaveBlock:
    mov es, dx
    mov si, tcpStore+392
    mov cx, 256
    rep movsw
%ifdef FULL170
    dec byte [umMode]
%else
    mov byte [umMode], 2
%endif
umTouch:
    mov ax, [lanTicks]
    mov [umLast], ax
    ret
umLast:
    dw 0
%ifdef FULL155
umExpire:
    mov dl, [umMode]
    or dl, dl
    je short umReturn
    mov ax, [lanTicks]
    sub ax, [umLast]
    cmp ax, 55
    jae short umRelease
    cmp dl, 2
    jne short umReturn
    cmp byte [tcpState], 0
    je short umRelease
umReturn:
%else
umExpire:
    cmp byte [umMode], 0
    je short umReturn
    mov ax, [lanTicks]
    sub ax, [umLast]
    cmp ax, 55
    jae short umRelease
    cmp byte [umMode], 2
    jne short umReturn
    cmp byte [tcpState], 0
    je short umRelease
umReturn:
%endif
    ret
