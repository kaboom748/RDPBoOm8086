; Binary serial records. 8086, DS=ES=CS, DF clear; caller serializes use.
; Wire: A5 5A, kind, seqLo, length, session32, seqHi, data, CRC16/Modbus.
; All words little endian. Session and both counter words are CRC-covered.
; CRC covers kind through data. RX accepts at most 32 bytes, 48 bytes per
; slRead. TX borrows SI until slBusy clears; length 0..540, 64 bytes/pump.
; uGet: CF=1 empty else AL=byte. uPut: AL=byte, CF=1 full. Both preserve
; all except AX and flags. All APIs preserve IF, BP, ES and SS:SP.
; The two fixed sync bytes are outside the state cleared by slReset.
slTxLead:
    db 0xa5,0x5a
slTxHead:
    times 3 db 0
slTxLen:
    dw 0
; The session and high counter are already the last six header bytes.
; skNew sets the session before the first frame, skAck advances the high
; word only after both the pump and UART are idle. Neither changes on retry.
slTxSid:
    dw 0,0
slTxHi:
    dw 0
; One contiguous RX record. States 2..44 index its header and payload.
slKind:
    db 0
slSeq:
    dw 0
slLen:
    dw 0
slSid:
    dw 0,0
slHi:
    dw 0
slData:
    times 32 db 0
slBusy:
    db 0
slMalformed:
    db 0
slRxState:
    db 0
slRxCRC:
    dw 0xffff
slRxLow:
    db 0
slTxPtr:
    dw 0
slTxPos:
    dw 0
slTxCRC:
    dw 0xffff
slStateEnd:

slReset:
    push ax
    push cx
    push di
    xor ax, ax
    mov di, slTxHead
    mov cx, slStateEnd
    sub cx, di
    rep stosb
    dec ax
    mov [slRxCRC], ax
    mov [slTxCRC], ax
slRestore:
    pop di
    pop cx
    pop ax
    ret
slErase:
    push ax
    push cx
    push di
    xor ax, ax
    mov di, slData
    mov cx, 16
    rep stosw
    jmp short slRestore

; AL=kind, DX=sequence, SI=payload, CX=size. CF=1 on failure.
slStart:
    push ax
    push bx
    cmp byte [slBusy], 0
    jne short slStartBad
    cmp cx, 540
    ja short slStartBad
    mov bx, si
    add bx, cx
    jae short slStartGood
    or bx, bx
    jne short slStartBad
slStartGood:
    mov [slTxHead], al
    mov [slTxHead+1], dx
    mov [slTxLen], cx
    mov [slTxPtr], si
    call slRewind
    clc
slStartEnd:
    pop bx
    pop ax
    ret
slStartBad:
    stc
    jmp short slStartEnd

; Start or replay this immutable outgoing record, never an incoming input.
slRewind:
    push ax
    xor ax, ax
    mov [slTxPos], ax
    dec ax
    mov [slTxCRC], ax
    mov byte [slBusy], 1
    pop ax
    ret

; BX=CRC, AL=byte, AH=receive position. Preserve CX and AX.
slCrcByte:
    push cx
%ifdef APP190
    push ax
    mov cx, 1
    call crcOne
    pop ax
%else
    xor bl, al
    mov cx, 8
slCrcBit:
    shr bx, 1
    jae short slCrcNoPoly
    xor bx, 0xa001
slCrcNoPoly:
    loop slCrcBit
%endif
    pop cx
    ret

slPump:
    push ax
    push bx
    push dx
    mov dh, 64
    cmp byte [slBusy], 0
    je short slPumpDone
slPumpNext:
    mov bx, [slTxPos]
    cmp bx, 13
    jae short slTxPayload
    add bx, slTxLead
    mov al, [bx]
    cmp bx, slTxHead
    jb short slTxPlain
    jmp short slTxBody
slTxPayload:
    sub bx, 13
    cmp bx, [slTxLen]
    jae short slTxFinal
    add bx, [slTxPtr]
    mov al, [bx]
slTxBody:
    ; Advance CRC only after the UART accepts a header or payload byte.
    mov dl, al
    call uPut
    jb short slPumpDone
    mov al, dl
    mov bx, [slTxCRC]
    call slCrcByte
    mov [slTxCRC], bx
    jmp short slTxAdvanced
slTxFinal:
    mov ax, [slTxCRC]
    je short slTxPlain
    mov al, ah
    call uPut
    jb short slPumpDone
    inc word [slTxPos]
    mov byte [slBusy], 0
    jmp short slPumpDone
slTxPlain:
    call uPut
    jb short slPumpDone
slTxAdvanced:
    inc word [slTxPos]
    dec dh
    jne short slPumpNext
slPumpDone:
    pop dx
    pop bx
    pop ax
    ret

; CF=0 one complete record, CF=1 none. Stop on the first record.
; DEC preserves the carry set by slFeed on an incomplete last byte.
slRead:
    push ax
    push bx
    push di
    mov di, 48
slReadNext:
    call uGet
    jb short slReadDone
    call slFeed
    jae short slReadDone
    dec di
    jne short slReadNext
slReadDone:
    pop di
    pop bx
    pop ax
    ret

; Feed one byte. CF=0 only on a complete good record.
slFeed:
    mov bl, [slRxState]
    or bl, bl
    jne short slSyncSecond
slSeek:
    cmp al, 0xa5
    jne short slSeeking
    mov byte [slRxState], 1
slSeeking:
    stc
    ret
slSyncSecond:
    cmp bl, 1
    jne short slRxBody
    cmp al, 0x5a
    je short slSyncOK
    mov byte [slRxState], 0
    jmp short slSeek
slSyncOK:
    mov word [slRxCRC], 0xffff
    mov byte [slRxState], 2
    jmp short slSeeking
slRxBody:
    cmp bl, 45
    jae short slRxTrailer
    mov ah, bl
    mov bx, [slRxCRC]
    call slCrcByte
    mov [slRxCRC], bx
    mov bl, ah
    xor bh, bh
    sub bx, 2
    add bx, slKind
    mov [bx], al
    inc ah
    cmp ah, 13
    jb short slRxAdvance
    ; Check the complete length before the first payload write. With a
    ; maximum of 32 bytes the first trailer state is at most 13+32.
    mov bx, [slLen]
    cmp bx, 32
    ja short slRxBad
    add bl, 13
    cmp ah, bl
    jb short slRxAdvance
    mov ah, 45
slRxAdvance:
    mov [slRxState], ah
slFeedNone:
    stc
    ret
slRxTrailer:
    jne short slRxHigh
    mov [slRxLow], al
    inc byte [slRxState]
    jmp short slFeedNone
slRxHigh:
    mov ah, al
    mov al, [slRxLow]
    cmp ax, [slRxCRC]
    jne short slRxBadHigh
    mov byte [slRxState], 0
    clc
    ret
slRxBadHigh:
    mov al, ah
slRxBad:
    ; The state immediately follows the sticky malformed indicator.
    mov word [slMalformed], 1
    call slErase
    jmp near slSeek

