packetProbe:
    call packetGet
    mov si, bx
    cmp si, 0xfff4
    ja short packetMissing
    mov cl, 4
    shr bx, cl
    add bx, ax
    jb short packetMissing
    cmp bx, 0x50
    jb short packetMissing
    cmp bx, 0x9fff
    jb short packetSignature
    cmp bx, 0xc000
    jb short packetMissing
    cmp bx, 0xffff
    je short packetMissing
packetSignature:
    ; The entire nine-byte string fits in ES. Return the original vector
    ; in both BX and SI, and leave AX unchanged for the resident caller.
    mov bx, si
    mov di, si
    add di, 3
    mov si, packetID
    mov cx, 9
    cld
    repe cmpsb
    mov si, bx
    jne short packetMissing
    ret
packetID:
    db 'PKT DRVR',0
packetMissing:
    stc
    ret
