vgReceive:
    ; A key or pointer request can cross PAUSE in flight. Consume it
    ; in TCP order without queuing or executing it on the replacement
    ; page. Only a previously approved, suspended input route qualifies.
    cmp byte [vwApproved], 1
    jne short vgNormalInput
    cmp byte [rkMode], 3
    je short vgBarrier
    cmp word [rkMode], 0xff01
    jne short vgNormalInput
vgDropOld:
    cmp cl, 2
    je short vgDiscardInput
    cmp cl, 8
    jne short vgNormalInput
    cmp byte [rmDesk], 0
    je short vgNormalInput
vgDiscardInput:
%ifdef APP181
    cmp byte [skLive], 1
    jne short skNetDiscard
    ret
skNetDiscard:
%endif
    jmp near tcpOnlyAck
vgBarrier:
    ; FFFF cannot be a valid keyboard word. Because TCP preserves byte
    ; order, receiving it proves that all old input has been discarded.
    cmp cl, 2
    jne short vgDropOld
    mov ax, [bx+6]
    xor ax, [bx+2]
    cmp ax, 0xffff
    jne short vgDropOld
    mov byte [rkMode], 2
    mov di, tcpStore
    mov ax, 0x0281
    stosw
    mov al, 75
    mov ah, [rkFlags]
    add ah, 48
    stosw
    mov word [tcpUsed], 4
    jmp near tcpLiveSend
vgNormalInput:
    jmp near rkReceive
