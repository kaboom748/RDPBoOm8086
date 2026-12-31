
; 0 disabled, 1 locally armed, 2 awaiting a block, 3 waiting for the
; caller's read. Input uses bytes 384..903 of the existing HTTP store.
umMode:
    db 0
tcpUpdate:
    ; tcpAccumulate already checked the mode, FIN and 520-byte limit.
    cmp cx, 520
    jb short umPartial
    cmp word [bx], 0xfe82
    jne short umMalformed
    cmp word [bx+2], 2
    jne short umMalformed
    mov si, tcpStore+392
    mov di, si
    mov cx, 128
%ifdef FULL155
    call umUnmask
    mov [tcpCtlUsed], cx
%ifdef FULL170
    inc byte [umMode]
%else
    mov byte [umMode], 3
%endif
    mov word [tcpStore], 0x0181
    mov byte [tcpStore+2], 43
    mov word [tcpUsed], 3
    jmp near tcpLiveSend
umPartial:
    jmp near tcpOnlyAck
umMalformed:
    jmp near tcpInvalid
umUnmask:
    lodsw
    xor ax, [bx+4]
    stosw
    lodsw
    xor ax, [bx+6]
    stosw
    loop umUnmask
    ret
%else
%ifdef FULL154
    call umUnmask
    jmp short umComplete
%endif
umUnmask:
    lodsw
    xor ax, [bx+4]
    stosw
    lodsw
    xor ax, [bx+6]
    stosw
    loop umUnmask
%ifdef FULL154
    ret
umComplete:
%endif
    mov [tcpCtlUsed], cx
    mov byte [umMode], 3
    mov word [tcpStore], 0x0181
    mov byte [tcpStore+2], 43
    mov word [tcpUsed], 3
    jmp near tcpLiveSend
umPartial:
    jmp near tcpOnlyAck
umMalformed:
    jmp near tcpInvalid
%endif
