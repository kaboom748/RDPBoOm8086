; Experimental timer-only initial keyboard status, linked in 1.70H.
; DS=ES=CS, DF clear, serialized LAN visit after tcpPoll.
; Return carry only if a K status consumed the TCP slot.
; No DOS, video BIOS, keyboard BIOS or mouse driver call.
ihInitial:
    cmp byte [rkMode], 1
    jne short ihNoA
    cmp word [rkWord], 0
    jne short ihNoA
    cmp byte [txFull], 1
    jne short ihNoA
    cmp word [txId], 1
    jne short ihNoA
    cmp byte [tcpState], 6
    jne short ihNoA
    cmp byte [txState], 0
    je short ihCandidate
    cmp byte [txState], 3
    je short ihCandidate
ihNoA:
    clc
    ret
ihCandidate:
    call vgDescriptor
    jb short ihNoB
    call vwSafe
    jb short ihNoB
    cmp byte [txState], 3
    jne short ihCommitted
    call ntPump
ihCommitted:
    push es
    mov ax, 0x40
    mov es, ax
    call rkLocks
    pop es
    cmp word [rkMode], 0xff01
    jne short ihReady
    mov byte [rkMode], 3
    jmp short ihReport
ihReady:
    mov byte [rkMode], 2
ihReport:
%ifdef OPT190F
    mov bl, 75
    jmp near rbPublish
%else
    mov [rkFlags], al
    add al, 48
    mov ah, al
    mov al, 75
    mov di, tcpStore
    mov bx, 0x0281
    mov [di], bx
    mov [di+2], ax
    mov word [tcpUsed], 4
    call tcpLiveSend
    stc
    ret
%endif
ihNoB:
    clc
    ret
