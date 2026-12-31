; Shared 8086 BIOS text-page checks, save/restore, labels and frame.
; The caller selects its own save area at dlgSeg:dlgOffset.
%ifdef NET142
dlgRecords:
    push cs
    pop es
    cld
    mov si, textVbe
    mov di, dlgVbe
    mov cx, 3
    ret
%endif
dlgSame:
    call dlgGeometry
    jb short dlgUnsafe
%ifdef NET142
    ; SI and DI now point to the two page bytes.
%ifdef FULL170
    cmpsb
%else
    mov al, [si]
    cmp al, [di]
%endif
%else
    mov al, [textPage]
    cmp al, [dlgPage]
%endif
%ifdef FULL155
    jne short dlgUnsafe
    ret
dlgGeometry:
%else
    jne short dlgUnsafe
    clc
    ret
dlgGeometry:
%endif
    call textMode
    jb short dlgUnsafe
%ifdef NET142
    call dlgRecords
    repe cmpsw
%else
    mov ax, [textVbe]
    cmp ax, [dlgVbe]
    jne short dlgUnsafe
    mov al, [textMono]
    cmp al, [dlgMono]
    jne short dlgUnsafe
    mov al, [textNumber]
    cmp al, [dlgMode]
    jne short dlgUnsafe
    mov al, [textCols]
    cmp al, [dlgCols]
    jne short dlgUnsafe
    mov al, [textRows]
    cmp al, [dlgRows]
%endif
%ifdef FULL155
    jne short dlgUnsafe
    ret
dlgUnsafe:
%else
    jne short dlgUnsafe
    clc
    ret
dlgUnsafe:
%endif
    stc
    ret

; BIOS cursor addressing on the original text page. Save both character
; and attribute, including the space beneath the right and bottom shadow.
dlgCells:
%ifdef FULL154
    push cs
    pop es
%else
    mov es, [dlgSeg]
%endif
    mov di, [dlgOffset]
    xor dx, dx
dlgNextCell:
    call dlgPosition
    mov bh, [dlgPage]
    cmp byte [dlgWrite], 0
    jne short dlgPutBack
    mov ah, 8
    int 0x10
%ifdef FULL155
    mov [di], ax
%else
    mov [es:di], ax
%endif
    jmp short dlgNextColumn
dlgPutBack:
%ifdef FULL155
    mov ax, [di]
%else
    mov ax, [es:di]
%endif
    mov bl, ah
    mov cx, 1
    mov ah, 9
    int 0x10
dlgNextColumn:
    inc di
    inc di
%ifdef FULL154
    inc dx
    cmp dl, [dlgWidth]
%else
    add dl, 1
    cmp dl, [dlgWidth]
%endif
    jbe short dlgNextCell
    xor dl, dl
%ifdef FULL170
    inc dh
    cmp dh, [dlgHeight]
%else
    add dh, 1
    cmp dh, [dlgHeight]
%endif
    jbe short dlgNextCell
    push cs
    pop es
    ret
dlgPosition:
    push ax
    push dx
    mov bh, [dlgPage]
%ifdef FULL155
    ; A valid layout keeps the rightmost column below 255.
    add dx, [dlgLeft]
%else
    add dh, [dlgTop]
    add dl, [dlgLeft]
%endif
    mov ah, 2
    int 0x10
    pop dx
    pop ax
    ret
; Relative row DH and column DL, character AL, color BL and count CX.
dlgOne:
    mov cx, 1
dlgSpan:
    call dlgPosition
    push bx
    cmp byte [dlgMono], 0
    je short dlgColor
    ; Monochrome: video off for the shadow, inverse for actions.
    cmp bl, 8
    je short dlgShadow
    and bl, 0x70
    cmp bl, 0x10
    mov bl, 0x0f
    je short dlgColor
    mov bl, 0x70
    jmp short dlgColor
dlgShadow:
    mov bl, 7
dlgColor:
    mov bh, [dlgPage]
    mov ah, 9
    int 0x10
    pop bx
    ret
; Table of row, column, attribute and NUL-terminated OEM text.
dlgTable:
    cld
    lodsb
    cmp al, 255
    je short dlgReturn
%ifdef RAM140
    ; Shared rows start with FEh, two (column,row) pairs, then ink
    ; and a single string. Select the coordinates before the BIOS call.
    cmp al, 254
    jne short dlgFixed
%ifdef FULL170
    lodsw
    xchg ax, dx
    lodsw
    cmp byte [dlgWidth], 38
    je short dlgInk
    xchg ax, dx
%else
    lodsw
    mov dx, ax
    lodsw
    cmp byte [dlgWidth], 38
    je short dlgInk
    mov dx, ax
%endif
    jmp short dlgInk
dlgFixed:
%endif
%ifdef FULL170
    mov ah, al
    lodsb
    xchg ax, dx
%else
    mov dh, al
    lodsb
    mov dl, al
%endif
dlgInk:
    lodsb
    mov bl, al
dlgLetter:
    lodsb
    or al, al
    je short dlgTable
    call dlgOne
%ifdef FULL154
    inc dx
    jmp short dlgLetter
%else
    add dl, 1
    jmp short dlgLetter
%endif
dlgReturn:
    ret

%ifdef FULL154
dlgFrame:
    xor dx, dx
    xor cx, cx
    mov ax, 0xbbc9
    call dlgRule
    mov dh, 1
dlgRow:
    xor dl, dl
    mov bl, 0x1b
    mov al, 186
    call dlgOne
    mov dl, 1
    mov cl, [dlgWidth]
    sub cl, 2
    mov bl, 0x1f
    cmp dh, 1
    jne short dlgPaper
    mov bl, 0x30
dlgPaper:
    mov al, 32
    call dlgSpan
    mov bl, 0x1b
    mov al, 186
    call dlgEdge
    call dlgShade
%ifdef FULL170
    inc dh
    mov al, dh
    inc ax
%else
    add dh, 1
    mov al, dh
    add al, 1
%endif
    cmp al, [dlgHeight]
    jb short dlgRow
    mov ax, 0xbcc8
    call dlgRule
    call dlgShade
%ifdef FULL170
    ; dlgShade returned on the last border row.
    inc dh
    mov dl, 1
%else
    mov dh, [dlgHeight]
    mov dl, 1
%endif
    mov cl, [dlgWidth]
    jmp near dlgSpan
dlgRule:
    push ax
    xor dl, dl
    mov bl, 0x1b
    mov cl, [dlgWidth]
    mov al, 205
    call dlgSpan
    pop ax
    push ax
    call dlgOne
    pop ax
    mov al, ah
dlgEdge:
    mov dl, [dlgWidth]
    dec dx
    jmp near dlgOne
dlgShade:
    inc dx
    mov al, 176
    mov bl, 8
    jmp near dlgOne
%else
dlgFrame:
    xor dx, dx
    xor cx, cx
    mov cl, [dlgWidth]
    mov bl, 0x1b
    mov al, 205
    call dlgSpan
    mov al, 201
    call dlgOne
    mov dl, [dlgWidth]
    sub dl, 1
    mov al, 187
    call dlgOne
    mov dh, 1
dlgRow:
    xor dl, dl
    mov bl, 0x1b
    mov al, 186
    call dlgOne
    mov dl, 1
    mov cl, [dlgWidth]
    sub cl, 2
    mov bl, 0x1f
    cmp dh, 1
    jne short dlgPaper
    mov bl, 0x30
dlgPaper:
    mov al, 32
    call dlgSpan
    mov dl, [dlgWidth]
    sub dl, 1
    mov bl, 0x1b
    mov al, 186
    call dlgOne
    add dl, 1
    mov al, 176
    mov bl, 8
    call dlgOne
    add dh, 1
    mov al, dh
    add al, 1
    cmp al, [dlgHeight]
    jb short dlgRow
    mov dl, 0
    mov bl, 0x1b
    mov cl, [dlgWidth]
    mov al, 205
    call dlgSpan
    mov al, 200
    call dlgOne
    mov dl, [dlgWidth]
    sub dl, 1
    mov al, 188
    call dlgOne
    add dl, 1
    mov al, 176
    mov bl, 8
    call dlgOne
    mov dh, [dlgHeight]
    mov dl, 1
    mov cl, [dlgWidth]
    jmp near dlgSpan

%endif