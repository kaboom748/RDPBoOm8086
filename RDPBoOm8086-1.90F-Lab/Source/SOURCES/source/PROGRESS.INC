; Length negotiation. I = ask for input size, O = announce local output.
; Metadata is not a data block. It can be repeated without advancing.
xfBeginIn:
    mov byte [xfType], 73
    mov word [xfSize], 0
    call xfBlockIO
    jb short xfBeginFail
    cmp word [xfReplySize], 4
    jne short xfBeginFail
    mov ax, [xfData]
    mov dx, [xfData+2]
    call xfSetLength
    jb short xfBeginFail
    mov byte [xfType], 82
    jmp short xfStartMeter
xfBeginOut:
    mov bx, [xfHandle]
    xor cx, cx
    xor dx, dx
    mov ax, 0x4202
    int 0x21
    jb short xfBeginFail
    call xfSetLength
    jb short xfBeginFail
    mov [xfData], ax
    mov [xfData+2], dx
    xor cx, cx
    xor dx, dx
    mov ax, 0x4200
    int 0x21
    jb short xfBeginFail
    mov byte [xfType], 79
    mov word [xfSize], 4
    call xfBlockIO
    jb short xfBeginFail
    mov byte [xfType], 83
xfStartMeter:
    mov dx, xfMeter
    call say
    clc
    ret
xfSetLength:
    cmp dx, 16
    jb short xfSaveLength
    ja short xfBeginFail
    or ax, ax
    jne short xfBeginFail
xfSaveLength:
    mov [xfLength], ax
    mov [xfLength+2], dx
    clc
    ret
xfBeginFail:
    stc
    ret

; AX is the acknowledged byte count for this block. Only commit an exact
; length at EOF. Count 32-bit bytes and use a remainder for exact percentages.
xfAdvance:
    or ax, ax
    je short xfEndCount
    add [xfCount], ax
    adc word [xfCount+2], 0
    mov dx, [xfCount+2]
    cmp dx, [xfLength+2]
    ja short xfOver
    jb short xfRatio
    mov dx, [xfCount]
    cmp dx, [xfLength]
    ja short xfOver
xfRatio:
    mov bx, 100
    mul bx
    add ax, [xfRest]
    adc dx, [xfRest+2]
    mov bx, [xfPercent]
xfRaise:
    cmp bx, 99
    jae short xfNow
    cmp dx, [xfLength+2]
    jb short xfNow
    ja short xfIncPct
    cmp ax, [xfLength]
    jb short xfNow
xfIncPct:
    sub ax, [xfLength]
    sbb dx, [xfLength+2]
    inc bx
    jmp short xfRaise
xfNow:
    mov [xfRest], ax
    mov [xfRest+2], dx
    cmp bx, [xfPercent]
    je short xfCountOK
    mov [xfPercent], bx
    mov ax, bx
    mov bl, 10
    div bl
    add ax, 0x3030
    cmp al, 48
    jne short xfDigitsReady
    mov al, 32
xfDigitsReady:
    mov [xfDigits], ax
    mov dx, xfMeter
    call say
xfCountOK:
    clc
    ret
xfEndCount:
    mov ax, [xfLength]
    cmp ax, [xfCount]
    jne short xfOver
    mov ax, [xfLength+2]
    cmp ax, [xfCount+2]
    je short xfCountOK
xfOver:
    stc
    ret

; An overrun can leave the tail of the previous line still on the wire.
; Keep the UART at the negotiated speed until LF or an idle interval.
; Limit both byte and poll counts in case the clock or cable fails.
xfResync:
    cmp ah, 1
    je short xfDrained
    call dosClock
    mov [startTick], ax
    mov si, 300
    mov di, 32768
xfTail:
    call serialStatus
    and ah, 1
    je short xfQuiet
    call serialInput
    add word [gotBytes], 1
    adc word [gotBytes+2], 0
    cmp al, 10
    je short xfDrained
    dec si
    je short xfDrained
    call dosClock
    mov [startTick], ax
xfQuiet:
    dec di
    je short xfDrained
    mov ax, di
    or al, al
    jne short xfTail
    call dosElapsed
    cmp ax, 16
    jb short xfTail
xfDrained:
    ret

xfLength:
    dw 0,0
xfCount:
    dw 0,0
xfRest:
    dw 0,0
xfPercent:
    dw 0
xfMeter:
    db 13,'Transfer  '
xfDigits:
    db ' 0%   ',36
xfFull:
    db 13,'Transfer 100%   ',13,10,36
