; Local /XFER, G only. No timer or resident hook. One synchronous
; display read, using the active BIOS page. Block 0 is the video mode.
; In mode 13h the temporary DAC reuses the otherwise idle foreground
; packet buffer. /XFER never registers an Ethernet receiver.
xfGraphics:
    mov ah, 15
    int 0x10
    and al, 127
    mov [gfxMode], al
    mov [gfxPage], bh
    mov word [gfxWidth], 640
    mov word [gfxHeight], 200
    cmp al, 4
    jb short gfxUnsupported
    cmp al, 5
    jbe short gfxNarrow
    cmp al, 6
    je short gfxStart
    cmp al, 13
    je short gfxNarrow
    cmp al, 14
    je short gfxStart
    mov word [gfxHeight], 350
    cmp al, 16
    je short gfxStart
    mov word [gfxHeight], 480
    cmp al, 17
    je short gfxStart
    cmp al, 18
    je short gfxStart
    cmp al, 19
    jne short gfxUnsupported
    or bh, bh
    jne short gfxUnsupported
    call gfxPalette
    jae short gfxStart
    jmp near gfxError
gfxUnsupported:
    jmp near xfCancel
gfxNarrow:
    mov word [gfxWidth], 320
gfxStart:
    mov byte [xfType], 71
    mov word [xfBlock], 0
    mov word [xfSize], 1
    mov al, [gfxMode]
    mov [xfData], al
    call gfxSend
    jae short gfxBegin
    jmp near gfxError
gfxBegin:
    cmp byte [gfxMode], 19
    jne short gfxPlanar
    ; 256 BIOS DAC triples followed by one byte per pixel.
    mov word [gfxWidth], 320
    mov word [gfxHeight], 200
    mov si, rxTail
    mov cx, 6
    mov ax, ds
    call gfxCopy
    jb short gfxError
    call gfxLinear
    jb short gfxPlanar
    mov ax, 0xa000
    xor si, si
    mov cx, 500
    call gfxCopy
    jb short gfxError
    jmp short gfxEnd

gfxPlanar:
    xor cx, cx
    xor dx, dx
gfxFresh:
    mov di, xfData
gfxPair:
    call gfxPixel
    cmp byte [gfxMode], 19
    je short gfxStore
    shl al, 1
    shl al, 1
    shl al, 1
    shl al, 1
    mov [gfxHigh], al
    call gfxPixel
    and al, 15
    or al, [gfxHigh]
gfxStore:
    mov [di], al
    inc di
    cmp cx, [gfxWidth]
    jb short gfxMore
    xor cx, cx
    inc dx
gfxMore:
    mov ax, di
    sub ax, xfData
    cmp dx, [gfxHeight]
    jae short gfxLast
    cmp ax, 128
    jb short gfxPair
    mov [xfSize], ax
    push cx
    push dx
    call gfxSend
    pop dx
    pop cx
    jae short gfxFresh
    jmp short gfxError
gfxLast:
    mov [xfSize], ax
    call gfxSend
    jb short gfxError
gfxEnd:
    mov word [xfSize], 0
    call gfxSend
    jb short gfxError
    call gfxClear
    jmp near xfOK
gfxError:
    call gfxClear
    jmp near xfFail

; INT 10h AH=0Dh. Preserve loop coordinates across vendor BIOSes.
gfxPixel:
    mov bh, [gfxPage]
    mov ah, 13
    push ds
    push cx
    push dx
    push di
    int 0x10
    pop di
    pop dx
    pop cx
    pop ds
    inc cx
    ret

; Fast path only after BIOS confirmation of a classic VGA/MCGA mode
; and agreement at non-adjacent pixels. Never write the video segment.
; Unidentified video, mismatches and /BIOS continue via INT 10h/0Dh.
gfxLinear:
    mov al, [serialMode]
    and al, 128
    jne short gfxUseBIOS
    mov ax, 0x1a00
    mov bx, 0xffff
    int 0x10
    cmp al, 0x1a
    jne short gfxUseBIOS
    cmp bl, 7
    jb short gfxUseBIOS
    cmp bl, 12
    ja short gfxUseBIOS
    cmp bl, 9
    je short gfxUseBIOS
    mov si, gfxSamples
gfxSample:
    cld
    lodsw
    mov cx, ax
    lodsw
    mov dx, ax
    lodsw
    mov di, ax
    push si
    call gfxPixel
    pop si
    push es
    mov bx, 0xa000
    mov es, bx
    cmp al, [es:di]
    pop es
    jne short gfxUseBIOS
    cmp si, gfxSamplesEnd
    jb short gfxSample
    clc
    ret
gfxUseBIOS:
    stc
    ret
gfxSamples:
    dw 0,0,0,319,0,319,97,57,18337,160,100,32160
    dw 235,151,48555,0,199,63680,319,199,63999
gfxSamplesEnd:

; AX = verified source segment, SI = offset, CX = number of blocks.
gfxCopy:
    mov word [xfSize], 128
gfxCopyNext:
    push cx
    mov cx, 128
    mov di, xfData
    push ds
    pop es
    push ds
    mov ds, ax
    cld
    rep movsb
    pop ds
    push ax
    push si
    call gfxSend
    pop si
    pop ax
    pop cx
    jb short gfxCopyEnd
    loop gfxCopyNext
gfxCopyEnd:
    ret

; Reject a changed mode/page before publishing another block.
gfxSend:
    mov ah, 15
    push ds
    int 0x10
    pop ds
    and al, 127
    cmp al, [gfxMode]
    jne short gfxInvalid
    cmp bh, [gfxPage]
    jne short gfxInvalid
    push ds
    pop es
    cld
    call xfBlockIO
    jb short gfxInvalid
    add word [xfBlock], 1
    clc
    ret
gfxInvalid:
    stc
    ret

; Unsupported DAC queries can leave a buffer unchanged. Do not send
; stale bytes as RGB values, require all 768 components in 0..63.
gfxPalette:
    push ds
    pop es
    mov di, rxTail
    mov cx, 768
    mov al, 255
    cld
    rep stosb
    mov ax, 0x1017
    xor bx, bx
    mov cx, 256
    mov dx, rxTail
    push ds
    int 0x10
    pop ds
    mov si, rxTail
    mov cx, 768
    cld
gfxDAC:
    lodsb
    cmp al, 63
    ja short gfxInvalid
    loop gfxDAC
    clc
    ret

gfxClear:
    push ds
    pop es
    cld
    xor ax, ax
    mov [gfxHigh], al
    mov di, rxTail
    mov cx, 768
    rep stosb
    mov di, xfData
    mov cx, 128
    rep stosb
    mov di, xfNum
    add di, 5
    mov cx, xfRxLimit
    sub cx, di
    rep stosb
    ret
gfxMode:
    db 0
gfxPage:
    db 0
gfxWidth:
    dw 0
gfxHeight:
    dw 0
gfxHigh:
    db 0
