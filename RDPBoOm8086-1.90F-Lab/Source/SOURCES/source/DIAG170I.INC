; Isolated diagnostic prototype. No keystroke, coordinate, address, or key
; material is retained. All counters saturate at FFFFh ("at least FFFFh").
; A nested NMI diagnostic event is dropped while another event/snapshot owns
; the single-byte guard. It is never counted with a torn read/modify/write.
; Caller passes BX=counter; all registers and FLAGS, including IF, survive.
dgCount:
    pushf
    push ax
    mov al, 1
    xchg al, [cs:dgGuard]
    or al, al
    jne short dgCountExit
    cmp word [cs:bx], 0xffff
    je short dgCountDone
    inc word [cs:bx]
dgCountDone:
    mov byte [cs:dgGuard], 0
dgCountExit:
    pop ax
    popf
    ret

dgGuard:
    db 0

; Classify only the BIOS service number, never the input word or flags.
dgKey:
    pushf
    push bx
    mov bx, dgK00
    cmp ah, 0
    je short dgKeySave
    mov bx, dgK01
    cmp ah, 1
    je short dgKeySave
    mov bx, dgK10
    cmp ah, 16
    je short dgKeySave
    mov bx, dgK11
    cmp ah, 17
    je short dgKeySave
    mov bx, dgKOther
dgKeySave:
    call dgCount
    pop bx
    popf
    ret

dgCounters:
dg08:
    dw 0
dg1c:
    dw 0
dgK00:
    dw 0
dgK01:
    dw 0
dgK10:
    dw 0
dgK11:
    dw 0
dgKOther:
    dw 0
dgVisit:
    dw 0
dgWork:
    dw 0
dgPass:
    dw 0
dgBail:
    dw 0
dgQueue:
    dw 0
dgAccepted:
    dw 0
dgBusy:
    dw 0
dgExpired:
    dw 0
dgNoDos:
    dw 0
dgDosBusy:
    dw 0
dgPicBusy:
    dw 0
dgVector:
    dw 0
dgCountersEnd:
dgSnapshot:
    times 38 db 0
dgBuffer:
    times 6 db 0

; XCHG owns a snapshot without masking IRQs. A nested update skips while
; the guard is held. The original IF and all caller registers are preserved
; by the outer device driver. Display uses the existing BIOS teletype path.
%ifdef OPT190F
; The DOS device entry saves all registers and sets DS=CS, DF=0.
; Keep the same single snapshot lock for reading and clearing.
dgShow:
    mov dl, 1
    jmp short dgAcquire
dgClear:
    xor dl, dl
dgAcquire:
    pushf
    mov word [nbyte], 0
    mov al, 1
    xchg al, [dgGuard]
    or al, al
    jne short dgShowBusy
    push es
    push cs
    pop es
    mov cx, 19
    or dl, dl
    je short dgReset
    mov si, dgCounters
    mov di, dgSnapshot
    rep movsw
    jmp short dgRelease
dgReset:
    xor ax, ax
    mov di, dgCounters
    rep stosw
dgRelease:
    pop es
    mov byte [dgGuard], 0
    popf
    or dl, dl
    je short dgDone
    call dgScreen
    mov si, dgHeader
    call ipPrint
    mov si, dgSnapshot
    mov cx, 15
    call dgWords
    mov si, dgDetailHeader
    call ipPrint
    mov si, dgSnapshot+30
    mov cx, 4
    call dgWords
    mov si, dgNewline
    jmp near ipPrint
dgScreen:
    mov ah, 15
    int 0x10
    mov bl, 7
dgDone:
    ret
dgShowBusy:
    popf
    call dgScreen
    mov si, dgBusyText
    jmp near ipPrint
dgWords:
dgNext:
    lodsw
    push si
    mov di, dgBuffer
    call hexword
    mov byte [di], 32
    mov si, dgBuffer
    call ipPrint
    pop si
    loop dgNext
    ret
dgHeader:
    db 'HEX SAT FFFF: IRQ08 1C K00 K01 K10 K11 KOTHER VISIT WORK PASS BAIL QUEUE OK BUSY EXPIRED',13,10,0
dgDetailHeader:
    db 13,10,'NODOS DOSBUS PICBUS VECTOR',13,10,0
dgNewline:
    db 13,10,0
dgBusyText:
    db 'Diagnostics busy. Retry.',13,10,0
%else
dgShow:
    pushf
    mov al, 1
    xchg al, [cs:dgGuard]
    or al, al
    je short dgShowLocked
    jmp near dgShowBusy
dgShowLocked:
    popf
    pushf
    push es
    push cs
    pop es
    mov si, dgCounters
    mov di, dgSnapshot
    mov cx, 19
    cld
dgCopyWord:
    movsw
    loop dgCopyWord
    pop es
    mov byte [cs:dgGuard], 0
    popf
    mov word [nbyte], 0
    mov ah, 15
    int 0x10
    mov bl, 7
    mov si, dgHeader
    call ipPrint
    mov si, dgSnapshot
    mov cx, 15
    call dgWords
    mov si, dgDetailHeader
    call ipPrint
    mov si, dgSnapshot+30
    mov cx, 4
    call dgWords
    mov si, dgNewline
    jmp near ipPrint
dgWords:
dgNext:
    lodsw
    push si
    mov di, dgBuffer
    call hexword
    mov byte [di], 32
    mov si, dgBuffer
    call ipPrint
    pop si
    loop dgNext
    ret
dgHeader:
    db 'HEX SAT FFFF: IRQ08 1C K00 K01 K10 K11 KOTHER VISIT WORK PASS BAIL QUEUE OK BUSY EXPIRED',13,10,0
dgDetailHeader:
    db 13,10,'NODOS DOSBUS PICBUS VECTOR',13,10,0
dgNewline:
    db 13,10,0
dgBusyText:
    db 'Diagnostics busy. Retry.',13,10,0
dgShowBusy:
    popf
    mov word [nbyte], 0
    mov ah, 15
    int 0x10
    mov bl, 7
    mov si, dgBusyText
    jmp near ipPrint

; Nested updates skip while the guard is held. Observations after reset
; include the DOS shell and other software as well as MSD.
dgClear:
    pushf
    mov al, 1
    xchg al, [cs:dgGuard]
    or al, al
    jne short dgShowBusy
    popf
    pushf
    push es
    push cs
    pop es
    mov di, dgCounters
    xor ax, ax
    mov cx, 19
    cld
dgClearWord:
    stosw
    loop dgClearWord
    pop es
    mov byte [cs:dgGuard], 0
    popf
    mov word [nbyte], 0
    ret

%endif
