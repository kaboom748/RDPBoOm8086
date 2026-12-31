; In 1.42 the test supervisor supplies tdSource and tdAccess. In 1.50
; the approved read-only viewer supplies a BIOS-validated descriptor.
; The real one-segment TCP engine owns a retained range until an exact
; cumulative ACK. No DOS services or hardware hooks are added.
ntActive:
    db 0
ntSource:
    dw 0
ntStart:
    cmp byte [txState], 0
    jne short ntRefuse
    mov ah, 1
    call tdOwner
    jne short ntRefuse
    cmp byte [lanWeb], 1
    jne short ntRefuse
    cmp byte [lanOwner], 2
    jne short ntRefuse
    mov al, [lanSlot]
    sub al, 2
    cmp al, 1
    ja short ntRefuse
    cmp word [tcpCtlUsed], 0
    jne short ntRefuse
    cmp byte [ntActive], 1
    je short ntExisting
    call tdCancel
    mov byte [ntActive], 1
ntExisting:
    call txStart
    or al, al
    jne short ntBack
    ; Invalid view, cursor or exhausted frame ID. A new connection and
    ; local grant are required, including when no rows have been sent.
    jmp near tcpForget
ntRefuse:
    xor ax, ax
    ret

; Re-enter only in live-idle after the TCP engine advanced its sequence.
; One call scans at most one row. A Pong can temporarily own tcpStore
; after a text ACK. Detectors at +516 survive that exchange.
ntPump:
    mov al, [txState]
    cmp al, 3
    je short ntCommit
    cmp al, 2
    jne short ntRead
    call txAck
    or al, al
    je short ntReject
ntRead:
    call txStep
    or al, al
    je short ntReject
    cmp al, 2
    je short ntRow
    cmp al, 3
    jne short ntBack
    ; The previous row is acknowledged. Reuse its first four bytes.
    mov di, txPair
    movsw
    movsw
    mov al, 0x80
    jmp short ntHeader
ntCommit:
    call txCommit
    or al, al
    jne short ntBack
ntReject:
    jmp near tcpInvalid
ntBack:
    ret
ntRow:
    xor al, al
ntHeader:
%ifdef VIEW150
    ; A page flip during the copy must not publish the just-read row.
    push ax
    push cx
    call vtSame
    pop cx
    pop ax
    jae short vwMaySend
    jmp near vwDropped
vwMaySend:
%endif
    mov di, txPair
    cmp byte [txCount], 0
    jne short ntLength
    ; First row or a cursor-only update, already contiguous.
    mov di, ntFirst
    add cx, 20
    or al, 2
ntLength:
    mov ah, cl
    cmp cx, 125
    jbe short ntShort
    dec di
    dec di
    mov [di], ch
    mov [di+1], cl
    mov ah, 126
    inc cx
    inc cx
ntShort:
    dec di
    dec di
    mov [di], ax
    inc cx
    inc cx
    mov [ntSource], di
    mov [tcpUsed], cx
    jmp near tcpLiveSend

; Cleanup also runs on timeout, reset, vector loss and DHCP expiry.
; The normal monitor and maintenance buffer are never erased here.
ntDetach:
    cmp byte [ntActive], 0
    je short ntBack
    push es
    push cs
    pop es
    xor ax, ax
    mov [ntActive], al
    mov [ntSource], ax
    mov [tdAccess], al
    call txClose
    cmp byte [umMode], 0
    jne short ntKept
%ifdef FULL151
ntWipe:
    ; Both callers have saved ES and set ES=CS, AX=0.
%endif
    mov di, tcpStore
    mov cx, 768
    rep stosw
ntKept:
    pop es
    ret
ntEnd:
