; DS = ES = CS and DF clear. No device calls. Only the serialized
; supervisor may transfer a record. No full frame on the DOS side.
; txStart takes a packed cursor in DH:DL or FFFFh. AL=1 on success.
; Wait for the first row or footer before delivering the 20-byte header.
txStart:
    cmp byte [txState], 0
    jne short txAbort
%ifdef VIEW150
    ; Renew the row baseline at the 16-bit frame boundary. A healthy
    ; connection has no fixed lifespan and frame zero stays reserved.
    cmp word [txId], 65535
    jne short vwFrameOK
    call tdCancel
    mov [txId], ax
vwFrameOK:
%endif
    push dx
    call tdBegin
    pop dx
    or al, al
    je short txAbort
    cmp dx, 0xffff
    je short txValid
    cmp dl, [tdWidth]
    jae short txAbort
    cmp dh, [tdHeight]
    jae short txAbort
txValid:
    mov [txCursor], dx
%ifdef NET142
    mov [ntCursor], dx
%endif
    mov ax, [txId]
    mov bx, ax
    inc ax
    je short txAbort
    mov [txId], ax
    mov al, [tdFull]
    mov [txFull], al
    or al, al
    je short txPriorOK
    xor bx, bx
txPriorOK:
    mov [txPrior], bx
    mov si, tdSaved
    mov di, txDesc
    mov cx, 5
    rep movsw
    mov byte [txCount], 0
txReady:
    mov al, 1
    mov [txState], al
    ret
txAbort:
    mov byte [txState], 0
    jmp near tdCancel

; AL=1 skipped, 2 row, 3 footer, 4 silent and complete, 0 rejected.
; SI:CX is the exact range to drain for 2 and 3. txPair immediately
; precedes the staged cells. No second copy or frame-sized allocation.
txStep:
    cmp byte [txState], 1
    jne short txAbort
    call tdStep
    cmp al, 1
    je short txReturn
    cmp al, 3
    je short txFinish
    cmp al, 2
    jne short txAbort
    call tdTrim
    or cx, cx
    je short txAbort
    mov ax, cx
    shr ax, 1
    mov ah, al
    mov al, [tdRow]
    mov [txPair], ax
    inc cx
    inc cx
    mov si, txPair
    call txContinue
    mov al, 2
    jmp short txPending
txFinish:
    cmp byte [txCount], 0
    jne short txSeal
    mov ax, [txCursor]
    cmp ax, [txLast]
    jne short txSeal
    ; A stable screen without a cursor change consumes no sequence ID.
    mov ax, [txPrior]
    mov [txId], ax
    mov byte [txState], 0
    mov al, 4
    ret
txSeal:
    mov si, txTail
    mov cx, 2
    call txContinue
    mov cl, 4
    mov al, 3
txPending:
    mov [txState], al
txReturn:
    ret

txAck:
    cmp byte [txState], 2
    jne short txBad
    call tdAck
    or al, al
    je short txBad
    add byte [txCount], 1
    jmp near txReady
txCommit:
    cmp byte [txState], 3
    jne short txBad
    mov al, 3
    call tdGuard
    jne short txBad
    mov ax, [txCursor]
    mov [txLast], ax
    mov byte [txState], 0
    mov al, 1
    ret
txBad:
    jmp near txAbort

; Shared CRC-16/MODBUS loop. Only non-empty ranges reach crcNext.
txContinue:
    push si
    push cx
    mov bx, [txCheck]
    ; Only hash the header when the first record actually exists. Idle
    ; scans never execute the bitwise CRC or emit an empty frame.
    cmp byte [txCount], 0
    jne short txCrc
    push si
    push cx
    mov si, txHead
    mov di, txHead+20
    mov bx, 0xffff
    call crcNext
    pop cx
    pop si
txCrc:
    mov di, si
    add di, cx
    call crcNext
    mov [txCheck], bx
    pop cx
    pop si
    ret
txClose:
    call tdClose
    ; tdClose returns AX=0 even when the shared workspace is busy.
    ; Clear state and last cursor, then skip the immutable RT prefix.
    mov di, txState
%ifdef NET142
    ; Clear the cursor, footer and WS prefix in the same pass.
    mov cx, 7
    rep stosw
%else
    stosw
    stosw
%endif
    mov di, txFull
    mov cx, txEnd
    sub cx, di
    rep stosb
    mov byte [txTail], 255
    ret
    align 2, db 0
txState:
    db 0,0
txLast:
    dw 0
%ifdef NET142
txCursor:
    dw 0
txTail:
    db 255
txCount:
    db 0
txCheck:
    dw 0
ntPrefix:
    times 4 db 0
ntFirst:
%endif
txHead:
    db 82,84,1
txFull:
    db 0
txId:
    dw 0
txPrior:
    dw 0
txDesc:
    times 10 db 0
%ifdef NET142
    ; Only the first fragment needs the RT header on the wire. After
    ; its ACK, the final four bytes can hold the next WS header. Keep
    ; txCursor outside that range until the sweep commits.
ntCursor:
    dw 0
%else
txCursor:
    dw 0
txTail:
    db 255
txCount:
    db 0
txCheck:
    dw 0
%endif
txPair:
    dw 0
txEnd:
