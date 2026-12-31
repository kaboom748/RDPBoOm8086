; SHA-256 for a single in-memory message. FIPS 180-4 section 6.2.
; DS:SI points to CX contiguous bytes. ES=DS. Source may not overlap
; the scratch in this module or wrap at the segment end. Input unchanged.
; Output is the 32-byte big-endian digest at digestBytes. Clobbers general
; registers except SP. DS, ES, SS and CS preserved, DF clear. Non-reentrant.
; Internally each 32-bit value is a pair of little-endian 16-bit words.
sha256:
    cld
    mov [sdLength], cx
    push si
    mov di, digestBytes
    mov si, sdIV
    mov cx, 32
    rep movsb
    pop si
    mov cx, [sdLength]
sdFull:
    cmp cx, 64
    jb short sdTail
    sub cx, 64
    call sdBlock
    jmp short sdFull
sdTail:
    mov di, sdPad
    push cx
    rep movsb
    mov al, 128
    stosb
    call sdZero
    pop cx
    cmp cx, 56
    jb short sdLengthField
    mov si, sdPad
    call sdBlock
    mov di, sdPad
    call sdZero
sdLengthField:
    ; The first five bytes of the 64-bit bit length are always zero.
    mov ax, [sdLength]
    mov dx, ax
    mov cl, 13
    shr dx, cl
    mov [sdPad+61], dl
    shl ax, 1
    shl ax, 1
    shl ax, 1
    mov [sdPad+62], ah
    mov [sdPad+63], al
    mov si, sdPad
    call sdBlock
    mov si, digestBytes
    mov di, si
    mov cx, 8
sdOutput:
    lodsw
    mov dx, ax
    lodsw
    mov [di], ah
    mov [di+1], al
    mov [di+2], dh
    mov [di+3], dl
    add di, 4
    loop sdOutput
    ret
sdZero:
    mov cx, sdPadEnd
    sub cx, di
    xor ax, ax
    rep stosb
    ret

; Compress the next 64 bytes. Return SI advanced by 64, CX preserved.
sdBlock:
    push cx
    mov di, sdW
    mov cx, 16
sdInput:
    lodsw
    mov [di+3], al
    mov [di+2], ah
    lodsw
    mov [di+1], al
    mov [di], ah
    add di, 4
    loop sdInput
    push si
    ; SI points to W[t-16]. The four terms have offsets 0, 4, 36, 56.
    mov si, sdW
sdSchedule:
    mov ax, [si+4]
    mov dx, [si+6]
    call sdSmall0
    add ax, [si]
    adc dx, [si+2]
    add ax, [si+36]
    adc dx, [si+38]
    mov [si+64], ax
    mov [si+66], dx
    mov ax, [si+56]
    mov dx, [si+58]
    call sdSmall1
    add [si+64], ax
    adc [si+66], dx
    add si, 4
    cmp si, sdExpanded
    jb short sdSchedule
    mov si, digestBytes
    mov di, sdInitial
    mov cx, 32
    rep movsb
    mov di, sdInitial
    mov si, sdW
    mov word [sdKptr], sdK

; DI addresses a,b,c,d,e,f,g,h. Sliding the window by four bytes costs
; less CPU time than copying six unchanged working words at every round.
sdRound:
    mov ax, [di+16]
    mov dx, [di+18]
    call sdBig1
    add ax, [di+28]
    adc dx, [di+30]
    add ax, [si]
    adc dx, [si+2]
    mov bx, [sdKptr]
    add ax, [bx]
    adc dx, [bx+2]
    add bx, 4
    mov [sdKptr], bx

    ; Ch(e,f,g) = ((f xor g) and e) xor g
    mov cx, [di+20]
    xor cx, [di+24]
    and cx, [di+16]
    xor cx, [di+24]
    mov bp, [di+22]
    xor bp, [di+26]
    and bp, [di+18]
    xor bp, [di+26]
    add ax, cx
    adc dx, bp
    add [di+12], ax
    adc [di+14], dx
    push dx
    push ax

    mov ax, [di]
    mov dx, [di+2]
    call sdBig0
    pop cx
    pop bp
    add ax, cx
    adc dx, bp
    ; Maj(a,b,c) = (a and b) or ((a xor b) and c)
    mov cx, [di]
    mov bx, [di+4]
    mov bp, cx
    and bp, bx
    xor cx, bx
    and cx, [di+8]
    or cx, bp
    add ax, cx
    adc dx, 0
    mov cx, [di+2]
    mov bx, [di+6]
    mov bp, cx
    and bp, bx
    xor cx, bx
    and cx, [di+10]
    or cx, bp
    add dx, cx
    sub di, 4
    mov [di], ax
    mov [di+2], dx
    add si, 4
    cmp si, sdWend
    jae short sdRoundDone
    jmp near sdRound
sdRoundDone:
    mov si, di
    mov di, digestBytes
    mov cx, 8
sdAccumulate:
    lodsw
    add [di], ax
    lodsw
    adc [di+2], ax
    add di, 4
    loop sdAccumulate
    pop si
    pop cx
    ret

; Rotations use DX:AX. Swapping the halves gives another 16 bits.
; Small sigma 0 combines ROR 7, ROR 18 and SHR 3.
sdSmall0:
    call sdRight2
    mov cx, dx
    mov bp, ax
    and dx, 0x3fff
    shr dx, 1
    rcr ax, 1
    xor cx, ax
    xor bp, dx
    mov ax, [si+4]
    mov dx, [si+6]
    call sdByte
    call sdLeft1
    xor ax, cx
    xor dx, bp
    ret

; Small sigma 1 combines ROR 17, ROR 19 and SHR 10.
sdSmall1:
    call sdRight1
    mov cx, dx
    mov bp, ax
    call sdRight2
    xor cx, dx
    xor bp, ax
    mov ax, [si+56]
    mov dx, [si+58]
    mov al, ah
    mov ah, dl
    mov dl, dh
    xor dh, dh
    shr dx, 1
    rcr ax, 1
    shr dx, 1
    rcr ax, 1
    xor ax, cx
    xor dx, bp
    ret

; Large sigma 0 combines ROR 2, ROR 13 and ROR 22.
sdBig0:
    call sdLeft3
    mov cx, dx
    mov bp, ax
    mov ax, [di]
    mov dx, [di+2]
    call sdRight2
    xor cx, ax
    xor bp, dx
    mov ax, [di]
    mov dx, [di+2]
    call sdByte
    call sdLeft2
    xor dx, cx
    xor ax, bp
    mov bx, dx
    mov dx, ax
    mov ax, bx
    ret

; Large sigma 1 combines ROR 6, ROR 11 and ROR 25.
sdBig1:
    call sdByte
    call sdLeft2
    mov cx, ax
    mov bp, dx
    call sdRight3
    xor cx, dx
    xor bp, ax
    call sdRight2
    xor ax, cx
    xor dx, bp
    ret

sdByte:
    mov bl, al
    mov al, ah
    mov ah, dl
    mov dl, dh
    mov dh, bl
    ret
sdRight3:
    mov bx, ax
    shr bx, 1
    rcr dx, 1
    rcr ax, 1
sdRight2:
    mov bx, ax
    shr bx, 1
    rcr dx, 1
    rcr ax, 1
sdRight1:
    mov bx, ax
    shr bx, 1
    rcr dx, 1
    rcr ax, 1
    ret
sdLeft3:
    mov bx, dx
    shl bx, 1
    rcl ax, 1
    rcl dx, 1
sdLeft2:
    mov bx, dx
    shl bx, 1
    rcl ax, 1
    rcl dx, 1
sdLeft1:
    mov bx, dx
    shl bx, 1
    rcl ax, 1
    rcl dx, 1
    ret

; FIPS 180-4 constants, low word first.
sdIV:
    dw 0xe667,0x6a09,0xae85,0xbb67,0xf372,0x3c6e,0xf53a,0xa54f
    dw 0x527f,0x510e,0x688c,0x9b05,0xd9ab,0x1f83,0xcd19,0x5be0
sdK:
    dw 0x2f98,0x428a,0x4491,0x7137,0xfbcf,0xb5c0,0xdba5,0xe9b5
    dw 0xc25b,0x3956,0x11f1,0x59f1,0x82a4,0x923f,0x5ed5,0xab1c
    dw 0xaa98,0xd807,0x5b01,0x1283,0x85be,0x2431,0x7dc3,0x550c
    dw 0x5d74,0x72be,0xb1fe,0x80de,0x06a7,0x9bdc,0xf174,0xc19b
    dw 0x69c1,0xe49b,0x4786,0xefbe,0x9dc6,0x0fc1,0xa1cc,0x240c
    dw 0x2c6f,0x2de9,0x84aa,0x4a74,0xa9dc,0x5cb0,0x88da,0x76f9
    dw 0x5152,0x983e,0xc66d,0xa831,0x27c8,0xb003,0x7fc7,0xbf59
    dw 0x0bf3,0xc6e0,0x9147,0xd5a7,0x6351,0x06ca,0x2967,0x1429
    dw 0x0a85,0x27b7,0x2138,0x2e1b,0x6dfc,0x4d2c,0x0d13,0x5338
    dw 0x7354,0x650a,0x0abb,0x766a,0xc92e,0x81c2,0x2c85,0x9272
    dw 0xe8a1,0xa2bf,0x664b,0xa81a,0x8b70,0xc24b,0x51a3,0xc76c
    dw 0xe819,0xd192,0x0624,0xd699,0x3585,0xf40e,0xa070,0x106a
    dw 0xc116,0x19a4,0x6c08,0x1e37,0x774c,0x2748,0xbcb5,0x34b0
    dw 0x0cb3,0x391c,0xaa4a,0x4ed8,0xca4f,0x5b9c,0x6ff3,0x682e
    dw 0x82ee,0x748f,0x636f,0x78a5,0x7814,0x84c8,0x0208,0x8cc7
    dw 0xfffa,0x90be,0x6ceb,0xa450,0xa3f7,0xbef9,0x78f2,0xc671
%ifdef APP139
%else
sdLength:
    dw 0
sdKptr:
    dw 0
sdPad:
    times 64 db 0
sdPadEnd:
sdW:
    times 192 db 0
sdExpanded:
    times 64 db 0
sdWend:
    times 256 db 0
sdInitial:
    times 32 db 0
digestBytes:
    times 32 db 0
%endif
