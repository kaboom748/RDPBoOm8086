; RFC 8017 sections 5.2.2, 8.2.2 and 9.2.
; Public verification only. Fixed RSA-2048, e=65537, SHA-256.
; DS=ES, signature and modulus are 256-byte big-endian strings.
; digestBytes contains the 32-byte digest of the authenticated input.
; No I/O. CF clear only for a complete, exact PKCS #1 v1.5 encoding.
verifySignature:
    cld
    mov si, rsaSignature
    mov di, rsaModulus
    cmp byte [di], 128
    jb short rvInvalid
    mov al, [rsaModulus+255]
    and al, 1
    je short rvInvalid
    mov cx, 256
    repe cmpsb
    jae short rvInvalid
    mov si, rsaModulus
    mov di, rvN
    call rvReverse
    mov si, rsaSignature
    mov di, rvBase
    call rvReverse
    ; The inputs are now arrays of little-endian 16-bit words.
    mov si, rvBase
    mov di, rvValue
    mov cx, 128
    rep movsw
    ; -N[0]^-1 mod 65536, starting at 1 mod 2.
    mov bx, 1
    mov cx, 4
rvInverse:
    mov ax, bx
    mul word [rvN]
    add ax, 2
    mul bx
    mov bx, ax
    loop rvInverse
    mov [rvFactor], bx
    ; Convert the signature to Montgomery form S*R, R=2^2048.
    mov bp, 2048
rvDouble:
    mov di, rvValue
    mov cx, 128
    clc
rvDoubleWord:
    rcl word [di], 1
    inc di
    inc di
    loop rvDoubleWord
    call rvNormalize
    dec bp
    jne short rvDouble
    jmp short rvPower
rvInvalid:
    stc
    ret

rvPower:
    ; Sixteen squarings, then a product by S in ordinary form.
    ; The final factor removes the Montgomery R at the same time.
    mov cx, 16
rvSquare:
    push cx
    mov si, rvValue
    call rvProduct
    pop cx
    loop rvSquare
    mov si, rvBase
    call rvProduct
    mov si, rvValue
    mov di, rvTmp
    call rvReverse
    ; Exactly 00 01, 202 FF bytes, 00, DER prefix, 32 digest bytes.
    mov si, rvTmp
    lodsw
    cmp ax, 0x0100
    jne short rvInvalid
    mov cx, 202
rvPad:
    lodsb
    cmp al, 255
    jne short rvInvalid
    loop rvPad
    mov di, rvSeparator
    mov cx, 20
    repe cmpsb
    jne short rvInvalid
    mov di, digestBytes
    mov cx, 32
    repe cmpsb
    jne short rvInvalid
    clc
    ret
rvSeparator:
    db 0,0x30,0x31,0x30,0x0d,0x06,0x09,0x60,0x86,0x48
    db 0x01,0x65,0x03,0x04,0x02,0x01,0x05,0x00,0x04,0x20
rvReverse:
    add si, 255
    mov cx, 256
rvReverseByte:
    mov al, [si]
    stosb
    dec si
    loop rvReverseByte
    ret

; rvValue := rvValue * [SI] * R^-1 mod N. Both factors below N.
; Form the schoolbook product in the first 256 words of rvTmp.
rvProduct:
    mov di, rvTmp
    mov cx, 257
    xor ax, ax
    rep stosw
    mov di, rvTmp
    mov cx, 128
rvOuter:
    push cx
    lodsw
    push si
    push di
    mov bx, ax
    mov si, rvValue
    call rvAccumulate
    mov [di], bp
    pop di
    inc di
    inc di
    pop si
    pop cx
    loop rvOuter
    ; Each pass cancels one low word by adding a multiple of N.
    ; A 257th word is reserved for a carry beyond the full product.
    mov di, rvTmp
    mov cx, 128
rvReduce:
    push cx
    push di
    mov ax, [di]
    mul word [rvFactor]
    mov bx, ax
    mov si, rvN
    call rvAccumulate
    add [di], bp
    jae short rvDoneCarry
rvCarry:
    inc di
    inc di
    add word [di], 1
    jb short rvCarry
rvDoneCarry:
    pop di
    inc di
    inc di
    pop cx
    loop rvReduce
    mov si, di
    mov di, rvValue
    mov cx, 128
    rep movsw
    mov ax, [si]
    shr ax, 1
    ; Fall through. The result is strictly less than 2*N.

; Normalize CF:rvValue. DEC, INC and LOOP preserve the carry.
rvNormalize:
    jb short rvSubtract
    mov si, rvNEnd
    mov di, rvValueEnd
    mov cx, 128
rvCompare:
    dec si
    dec si
    dec di
    dec di
    mov ax, [di]
    cmp ax, [si]
    jb short rvNormal
    ja short rvSubtract
    loop rvCompare
rvSubtract:
    mov si, rvN
    mov di, rvValue
    mov cx, 128
    clc
rvSubWord:
    lodsw
    sbb [di], ax
    inc di
    inc di
    loop rvSubWord
rvNormal:
    ret

; [DI] += BX * [SI] over 128 words. Return the high word in BP.
rvAccumulate:
    xor bp, bp
    mov cx, 128
rvInner:
    lodsw
    mul bx
    add ax, bp
    adc dx, 0
    add ax, [di]
    adc dx, 0
    stosw
    mov bp, dx
    loop rvInner
    ret

rvFactor:
    dw 0
; rvN, rvBase, rvValue and rvTmp occupy the beginning of the unused
; foreground Ethernet receive buffer in RDPCON.ASM.
