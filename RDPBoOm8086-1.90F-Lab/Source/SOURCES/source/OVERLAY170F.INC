; Standalone 8086 text overlay experiment. No hooks, BIOS or DOS calls.
; Near CALL ovMerge. All registers and flags preserved except CF.
; CF=0 complete, CF=1 invalid context (no video or table access).
; AX live nonzero generation, ES:DI live video segment and page origin.
; DS:SI points at a 16-byte local descriptor saved at the initial draw.
;   +0 generation word       +2 segment B000h/B800h
;   +4 page byte origin      +6 exclusive window limit, at most 8000h
;   +8 row pitch in bytes   +10 columns, rows (two bytes)
;  +12 left, top (bytes)    +14 width, height (bytes, including shadow)
; DS:DX overlay, DS:BX background, CX smaller table capacity in bytes.
; Both tables are packed char/attribute words, no row padding. DS must
; map a conventional-memory segment. The caller owns the storage and
; keeps code and stack separate. It must serialize access, establish a
; known linear text page, change the generation on geometry or context
; changes and keep the display stable throughout the call. No allocation.
; Writes identical to the overlay cannot be distinguished from no write.
ovMerge:
    pushf
    push ax
    push bx
    push cx
    push dx
    push si
    push di
    push bp
    mov bp, sp
    ; SS:BP +6 overlay, +8 capacity, +10 background, +14 saved flags.
    mov dx, ds
    cmp dx, 80
    jb short ovReject
    cmp dx, 0x9000
    ja short ovReject
    cmp si, 65520
    ja short ovReject
    or ax, ax
    je short ovReject
    cmp ax, [si]
    jne short ovReject
    mov ax, es
    cmp ax, [si+2]
    jne short ovReject
    and ah, 0xf7
    cmp ax, 0xb000
    jne short ovReject
    cmp di, [si+4]
    jne short ovReject
    mov bx, [si+8]
    mov ax, di
    or ax, bx
    test al, 1
    jne short ovReject
    mov cx, [si+14]
    or cl, cl
    je short ovReject
    or ch, ch
    je short ovReject
    mov ax, [si+12]
    add al, cl
    jb short ovReject
    cmp al, [si+10]
    ja short ovReject
    add ah, ch
    jb short ovReject
    cmp ah, [si+11]
    ja short ovReject
    ; The final row needs only its visible cells, not trailing padding.
    xor ax, ax
    mov al, [si+10]
    add ax, ax
    cmp ax, bx
    ja short ovReject
    mov cx, [si+6]
    cmp cx, 32768
    ja short ovReject
    sub cx, di
    jb short ovReject
    sub cx, ax
    jb short ovReject
    xor ax, ax
    mov al, [si+11]
    dec ax
    mul bx
    or dx, dx
    jne short ovReject
    cmp ax, cx
    jbe short ovBounds
ovReject:
    or byte [bp+14], 1
%ifdef APP170F
    jmp near ovExit
%else
    jmp short ovExit
%endif
ovBounds:
    ; Every coordinate inside the checked page now fits a word.
    xor ax, ax
    mov al, [si+13]
    mul bx
    add di, ax
    xor ax, ax
    mov al, [si+12]
    add ax, ax
    add di, ax
    mov al, [si+14]
    mul byte [si+15]
    add ax, ax
    cmp ax, [bp+8]
    ja short ovReject
    dec ax
    ; Inclusive ends allow a final byte at FFFFh.
    mov bx, [bp+10]
    mov dx, [bp+6]
    call ovSpan
    jb short ovReject
    xchg bx, dx
    call ovSpan
    jb short ovReject
    ; Distance of table starts must exceed the last relative byte.
    mov cx, dx
    sub cx, bx
    jae short ovDistance
    mov cx, bx
    sub cx, dx
ovDistance:
    cmp cx, ax
    jbe short ovReject
    and byte [bp+14], 254
    cld
    push dx
    mov dx, [si+14]
    mov bp, [si+8]
    xor cx, cx
    mov cl, dl
    sub bp, cx
    sub bp, cx
    mov si, bx
    pop bx
ovRow:
    mov cl, dl
%ifdef APP170F
    ; The linked timer cannot assume a stable page across IRQs. Check
    ; in short windows, resuming interrupts at most eight cells later.
ovGroup:
    pushf
    cli
    call pfValid
    jne short ovMoved
%endif
ovCell:
    mov ax, [es:di]
    cmp ax, [si]
    je short ovSame
    mov [bx], ax
    movsw
    jmp short ovNext
ovSame:
%ifdef APP170F
    add si, 2
    add di, 2
ovNext:
    add bx, 2
%else
    inc si
    inc si
    inc di
    inc di
ovNext:
    inc bx
    inc bx
%endif
%ifdef APP170F
    dec cx
    test cl, 7
    jne short ovCell
    popf
    or cx, cx
    jne short ovGroup
%else
    loop ovCell
%endif
    add di, bp
    dec dh
    jne short ovRow
ovExit:
    pop bp
    pop di
    pop si
    pop dx
    pop cx
    pop bx
    pop ax
    popf
    ret

%ifdef APP170F
ovMoved:
    popf
    mov bp, sp
    or byte [bp+14], 1
    jmp short ovExit
%endif
; Check DS:BX .. DS:BX+AX, rejecting wrap and descriptor overlap.
ovSpan:
    mov cx, bx
    add cx, ax
    jb short ovSpanEnd
    cmp cx, si
    jb short ovBelow
    mov cx, bx
    sub cx, si
    jb short ovSpanEnd
    cmp cx, 16
    ret
ovBelow:
    clc
ovSpanEnd:
    ret
ovEnd:
