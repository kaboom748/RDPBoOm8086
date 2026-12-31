; Standalone 8086 CP437 consent panel. No BIOS, DOS, ports or video I/O.
; Near CALL puRender. DS:DI = caller-owned writable conventional memory,
; CX = capacity in bytes (at least 406). Keep it separate from code/stack.
; AL = whole seconds left, 0..30. AH bit 0 = F10 armed, bit 1 = mono.
; DL = exact scope: 0 view, 1 keys, 2 moves, 3 clicks, 4 left drag.
; Permissions are cumulative. No other flag bits or scopes are accepted.
; Preserves all registers and flags except CF. CF=1 rejects before filling.
; CF=0 returns 29 x 7 packed words for a 28 x 6 box and its shadow.
; Skip (28,0) and (0,6) by coordinate. CCCCh is padding, not a color key.
; This only renders the caller's state. It cannot grant access or arm F10.
puRender:
    pushf
    cmp al, 30
    ja short puInvalid
    cmp ah, 3
    ja short puInvalid
    cmp dl, 4
    ja short puInvalid
    cmp cx, 406
    jb short puInvalid
    cmp di, 65130
    ja short puInvalid
    push ax
    push bx
    mov bx, ax
    mov ax, ds
    cmp ax, 80
    jb short puBadSeg
    cmp ax, 0x9000
    jbe short puValid
puBadSeg:
    pop bx
    pop ax
puInvalid:
    popf
    stc
    ret
puValid:
    push cx
    push dx
    push si
    push di
    push ds
    push es
    mov es, ax
    push cs
    pop ds
    cld
    mov dh, 0x1f
    test bh, 2
    je short puColor
    mov dh, 0x0f
puColor:
    mov ah, dh
    mov si, puTitle
    mov cx, 28
    call puChars
    mov ax, 0xcccc
    stosw
    or dl, dl
    je short puFirst
    mov si, puControl
puFirst:
    mov ah, dh
    call puLine
    mov al, 28
    mul dl
    add ax, puScopes
    mov si, ax
    mov ah, dh
    call puLine
    mov si, puStop
    call puLine
    ; The waiting and armed labels have the same width.
    mov ah, 0x4e
    test bh, 1
    je short puButton
    mov si, puAllow
    mov ah, 0x2f
puButton:
    test bh, 2
    je short puLabel
    mov ah, 0x70
puLabel:
    mov cl, 15
    call puChars
    mov si, puDeny
    mov ah, 0x4f
    test bh, 2
    je short puEscape
    mov ah, 0x70
puEscape:
    mov cl, 13
    call puChars
    call puShade
    mov cl, 17
    call puChars
    mov al, bl
    aam
    add ax, 0x3030
    mov cl, al
    mov al, ah
    mov ah, dh
    stosw
    mov al, cl
    stosw
    mov cl, 9
    call puChars
    call puShade
    mov ax, 0xcccc
    stosw
    mov ax, 0x08b0
    mov cl, 28
    rep stosw
    pop es
    pop ds
    pop di
    pop si
    pop dx
    pop cx
    pop bx
    pop ax
    popf
    clc
    ret
puLine:
    mov cl, 28
    call puChars
puShade:
    mov ax, 0x08b0
    stosw
    mov ah, dh
    ret
puChars:
    lodsb
    stosw
    loop puChars
    ret
puTitle:
    db 201,205,205,205,205,205,205,205,205,' LAN TEXT '
    db 205,205,205,205,205,205,205,205,187
puView:
    db 186,'    Share your screen?    ',186
puControl:
    db 186,' Share screen + keyboard  ',186
puScopes:
    db 186,'   View only. No input.   ',186
    db 186,'  only? No mouse access.  ',186
    db 186,'  + mouse movement only?  ',186
    db 186,'+ mouse moves and clicks? ',186
    db 186,'+ mouse moves/clicks/drag?',186
puStop:
    db 186,' Ctrl+both Shifts to stop ',186
puWait:
    db 186,'F10 Wait      '
puAllow:
    db 186,'F10 Allow once'
puDeny:
    db ' / Esc Deny ',186
puCountdown:
    db 200,205,205,205,205,205,' Auto-deny '
    db 's ',205,205,205,205,205,205,188
puEnd:
