; BIOS text console. Never select a page, write a video register or set a mode.
; All later BIOS cursor, character and attribute calls use textPage or an
; immutable copy of it. Do not infer an active page from a fixed RAM stride.
textMode:
%ifdef FULL154
    xor ax, ax
    mov [textVbe], ax
    mov [textMono], al
%else
    mov word [textVbe], 0
    mov byte [textMono], 0
%endif
    mov bh, 255
    mov ah, 15
    int 0x10
    and al, 127
%ifdef FULL170
    ; Keep AL until both the page and width have been validated.
%else
    mov [textNumber], al
%endif
    ; A BIOS that returns only AL is usable only with matching BDA state.
    cmp bh, 255
    jne short textHavePage
    cmp ah, 15
    jne short textBad
    push es
    mov dx, 0x40
    mov es, dx
    mov bh, [es:98]
    mov dx, [es:74]
    mov bl, [es:73]
    pop es
    and bl, 127
    cmp bl, al
    jne short textBad
    or dh, dh
    jne short textBad
    mov ah, dl
textHavePage:
    cmp bh, 7
    ja short textBad
    cmp ah, 20
    jb short textBad
    mov [textPage], bh
%ifdef FULL170
    mov [textNumber], ax
%else
    mov [textCols], ah
%endif
    cmp al, 7
    je short textHercules
    cmp al, 3
    jbe short textClassic
%ifdef FULL170
    jmp short textExtended
%else
    jmp near textExtended
%endif
textBad:
    stc
    ret
textHercules:
    ; Hercules graphics can masquerade as mode 07h in a BIOS query.
%ifdef FULL155
    call popHercCheck
%else
    push es
    mov dx, 0x40
    mov es, dx
    mov dl, [es:101]
    pop es
    and dl, 2
%endif
    jne short textBad
    jmp short textBlackWhite
textClassic:
    and al, 1
    jne short textGetRows
textBlackWhite:
    mov byte [textMono], 1
textGetRows:
    ; EGA/MCGA/VGA supply a last row or, on some EGAs, a row count.
    ; Prefer the BIOS data area when it corroborates one of those values.
    push es
    push bp
    xor bx, bx
    xor cx, cx
    mov dx, 24
    mov ax, 0x1130
    int 0x10
    mov ax, 0x40
    mov es, ax
    mov bl, [es:132]
    pop bp
    pop es
%ifdef FULL170
    jcxz short textLegacy
%else
    or cx, cx
    je short textLegacy
%endif
    cmp dl, bl
    je short textLastIndex
%ifdef FULL170
    inc bx
%else
    add bl, 1
%endif
    cmp dl, bl
    je short textExactRows
    ; No consistent extended BIOS data. Handle documented count variants.
    cmp dl, 25
    je short textExactRows
    cmp dl, 43
    je short textExactRows
    cmp dl, 50
    je short textExactRows
textLastIndex:
%ifdef FULL170
    inc dx
%else
    add dl, 1
%endif
    jmp short textExactRows
textLegacy:
    ; Pre-EGA IBM-compatible text modes have 25 rows.
    mov dl, 25
textExactRows:
    cmp dl, 12
    jb short textBad
%ifdef FULL170
    mov [textRows], dl
    ret
%else
    mov [textRows], dl
    clc
    ret
%endif

; Require a current VBE mode and its descriptor, never a vendor-specific
; mode number alone. Require BIOS character services, text memory model,
; valid character geometry and a width consistent with AH=0Fh.
textExtended:
    push es
    push bp
%ifdef NET142
    call popVbeQuery
    jb short textVFail
    mov [textVbe], bx
%else
    mov ax, 0x4f03
    int 0x10
    cmp ax, 0x004f
    jne short textVFail
    and bx, 0x3fff
    mov [textVbe], bx
    push cs
    pop es
    mov di, vbeInfo
    xor ax, ax
    mov cx, 128
    cld
    rep stosw
    mov cx, [textVbe]
    mov di, vbeInfo
    mov ax, 0x4f01
    int 0x10
    cmp ax, 0x004f
%endif
    jne short textVFail
%ifdef FULL155
    mov al, [si]
    and al, 0x17
    cmp al, 7
    jne short textVFail
    cmp byte [si+27], 0
    jne short textVFail
    xor ax, ax
    mov al, [textCols]
    cmp ax, [si+18]
    jne short textVFail
    mov dx, [si+20]
    or dh, dh
    jne short textVFail
    cmp dl, 12
    jb short textVFail
    mov [textRows], dl
    mov al, [si]
%else
    mov al, [vbeInfo]
    and al, 0x17
    cmp al, 7
    jne short textVFail
    cmp byte [vbeInfo+27], 0
    jne short textVFail
    xor ax, ax
    mov al, [textCols]
    cmp ax, [vbeInfo+18]
    jne short textVFail
    mov dx, [vbeInfo+20]
    or dh, dh
    jne short textVFail
    cmp dl, 12
    jb short textVFail
    mov [textRows], dl
    mov al, [vbeInfo]
%endif
    and al, 8
    jne short textVReady
    mov byte [textMono], 1
textVReady:
    pop bp
    pop es
    clc
    ret
textVFail:
    pop bp
    pop es
    stc
    ret
%ifdef NET142
    ; The active and saved geometry records are together in POPUP.INC.
%else
textVbe:
    dw 0
textMono:
    db 0
%endif
; vbeInfo is supplied by the caller.
