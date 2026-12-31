; 8086 resident UART. 8250 or 16550A, FIFO off or already enabled.
; CONTRACT: caller has expressly dedicated this exact COM *and* IRQ to us.
; Neither PIC masking nor IER=0 proves ownership or absence of a mouse.
; DS=CS and DF=0 on calls. uOpen/uClose make no DOS calls; preserve BP, ES,
; SS:SP and IF. uGet/uPut/uIdle preserve all registers except AX and FLAGS.
; A receive fault revokes the grant. Only an owned listener may stay open.
; Only canonical COM1/IRQ4 and COM2/IRQ3 with initially masked IRQ accepted.
; No FIFO programming, PIT, BIOS services, DOS calls or network operations.
; IRQ handler uses interrupted stack (under 40 bytes); it never enables IF.
; External: serialBase word, serialMode byte (odd direct-mode divisor * 2+1).
; Paired accesses below require the fault byte immediately after active
; and each ring tail immediately after its head. All are under CLI.
uActive:
    db 0
uFault:
    db 0
uLine:
    db 0
; Most recent open refusal: 1 configuration, 2 IRQ active, 3 UART busy.
uReason:
    db 0
; Only a local SCLR request may consume stale bytes during admission.
uStale:
    db 0
uDrain:
    db 0
uBase:
    dw 0
uVec:
    dw 0
uPrev:
    dw 0,0
uMask:
    db 0
uLcr:
    db 0
uMcr:
    db 0
uDll:
    db 0
uDlm:
    db 0
uFifo:
    db 0
uRxHead:
    db 0
uRxTail:
    db 0
uTxHead:
    db 0
uTxTail:
    db 0
; 128-slot rings use one empty slot; 127 bytes usable per direction.
%ifdef COM190
; The serial-only build has no network buffer after INIT. Empty
; producer/consumer indices guard both rings before the first IRQ.
uRxBuf equ lanBuf
uTxBuf equ lanBuf+128
%else
%ifdef OPT190F
; FULL defines the two contiguous 128-byte rings in LAN.INC.
%else
uRxBuf:
    times 128 db 0
uTxBuf:
    times 128 db 0
%endif
%endif

uOpen:
    pushf
    cli
    push es
    ; uReason/uStale are reset together.
    mov word [uReason], 1
    cmp byte [uActive], 0
    jne short uOpenFail
    mov ax, [serialBase]
    mov bx, 0x30
    mov cl, 16
    cmp ax, 0x3f8
    je short uOpenPort
    cmp ax, 0x2f8
    jne short uOpenFail
    mov bx, 0x2c
    mov cl, 8
uOpenPort:
    ; Direct bit in CF. Decrement before testing divisors 1..3 so
    ; zero wraps to FF and cannot pass the unsigned lower range.
    mov al, [serialMode]
    shr al, 1
    jae short uOpenFail
    dec al
    cmp al, 2
    jbe short uRateOK
    cmp al, 5
    je short uRateOK
    cmp al, 11
    je short uRateOK
uOpenFail:
    pop es
    popf
    stc
    ret
uRateOK:
    ; Refuse a live shared IRQ; never unmask it on failed acquisition.
    inc byte [uReason]
    mov dx, 0x21
    in al, dx
    and al, cl
    je short uOpenFail
    inc byte [uReason]
    mov dx, [serialBase]
    add dx, 3
    in al, dx
    cmp al, 0x40
    jae short uOpenFail
    mov [uLcr], al
    dec dx
    dec dx
    in al, dx
    or al, al
    jne short uOpenFail
    ; Check loopback before any optional discard. No writes on refusal.
    add dx, 3
    in al, dx
    ; A floating FF port also fails this loopback-bit test.
    test al, 0x10
    jne short uOpenFail
    mov [uMcr], al
    inc dx
    mov ch, 16
uReadStatus:
    in al, dx
    ; Require both transmit stages empty. No floating port, break or
    ; active error. A normal SCOM or /SAUTO never reads the data register.
    cmp al, 0x60
    je short uPortIdle
    cmp al, 0x61
    jne short uOpenFail
    mov byte [uStale], 1
    cmp byte [uDrain], 1
    jne short uOpenFail
    or ch, ch
    je short uOpenFail
    dec ch
    sub dx, 5
    in al, dx
    add dx, 5
    jmp short uReadStatus
uPortIdle:
    mov byte [uStale], 0
    mov [uMask], cl
    mov [uVec], bx
    mov ax, [serialBase]
    mov [uBase], ax
    xor ax, ax
    mov es, ax
    mov ax, [es:bx]
    mov [uPrev], ax
    mov ax, [es:bx+2]
    mov [uPrev+2], ax
    mov word [es:bx], uISR
    mov [es:bx+2], cs
    ; DX still points at LSR (base+5).
    dec dx
    dec dx
    mov al, 0x80
    out dx, al
    sub dx, 3
    in al, dx
    mov [uDll], al
    inc dx
    in al, dx
    mov [uDlm], al
    xor al, al
    out dx, al
    dec dx
    mov al, [serialMode]
    shr al, 1
    out dx, al
    add dx, 3
    mov al, 3
    out dx, al
    inc dx
    mov al, [uMcr]
    or al, 0x0b
    out dx, al
    xor ax, ax
    mov [uRxHead], ax
    mov [uTxHead], ax
    ; Clear the adjacent uLine and uReason bytes.
    mov [uLine], ax
    inc ax
    mov [uActive], ax
    ; Owned, IER still zero. Sample IIR only, never write FCR. Off
    ; cannot distinguish an 8250 from a 16550A in compatible mode.
    dec dx
    dec dx
    in al, dx
    and al, 0xc0
    mov [uFifo], al
    dec dx
    mov al, 5
    out dx, al
    mov dx, 0x21
    in al, dx
    xor cl, 255
    and al, cl
    out dx, al
    pop es
    popf
    clc
    ret

; CF clear if and only if both halves of our vector still match.
; On return ES:BX points to its IVT slot. Caller saves ES.
uOwner:
    xor ax, ax
    mov es, ax
    mov bx, [uVec]
    mov ax, cs
    cmp [es:bx+2], ax
    jne short uOther
    cmp word [es:bx], uISR
    jne short uOther
    ret
uOther:
    stc
    ret

; If someone replaced our vector, leave UART/PIC untouched and report fault.
; Caller must keep the resident code until the interrupt chain is restored.
uClose:
    pushf
    cli
    push es
    cmp byte [uActive], 0
    je short uCloseOK
    call uOwner
    jb short uCloseConflict
    ; An unexpected DLAB means base+1 is DLM, not IER. Do not change
    ; the vector or return the IRQ until the other owner clears DLAB.
    mov dx, [uBase]
    add dx, 3
    in al, dx
    test al, 0x80
    jne short uCloseConflict
    mov dx, 0x21
    in al, dx
    or al, [uMask]
    out dx, al
    mov dx, [uBase]
    inc dx
    xor al, al
    out dx, al
    inc dx
    inc dx
    mov al, 0x80
    out dx, al
    sub dx, 3
    mov al, [uDll]
    out dx, al
    inc dx
    mov al, [uDlm]
    out dx, al
    inc dx
    inc dx
    mov al, [uLcr]
    out dx, al
    inc dx
    mov al, [uMcr]
    out dx, al
    mov ax, [uPrev]
    mov [es:bx], ax
    mov ax, [uPrev+2]
    mov [es:bx+2], ax
    xor ax, ax
    mov [uActive], al
    mov [uRxHead], ax
    mov [uTxHead], ax
    ; Restore IF before the wipe: our UART source and IRQ are now disabled.
    ; The serialized foreground owner must not reopen during this wipe.
    pop es
    popf
    push es
    push ds
    pop es
    mov di, uRxBuf
    mov cx, 128
    rep stosw
    pop es
    clc
    ret
uCloseOK:
    pop es
    popf
    clc
    ret
uCloseConflict:
    or byte [uFault], 8
    pop es
    popf
    stc
    ret

; All accesses to shared queues are atomic against our IRQ, including IER.
uGet:
    pushf
    cli
    push bx
    mov ax, [uRxHead]
    cmp al, ah
    je short uGetEmpty
    mov bl, ah
    xor bh, bh
    add bx, uRxBuf
    mov al, [bx]
    mov byte [bx], 0
    inc ah
    and ah, 127
    mov [uRxTail], ah
    pop bx
    popf
    clc
    ret
uGetEmpty:
    pop bx
    popf
    stc
    ret
uPut:
    pushf
    cli
    push bx
    push dx
    cmp word [uActive], 1
    jne short uPutFull
    mov ah, al
    mov dx, [uBase]
    add dx, 3
    in al, dx
    test al, 0x80
    je short uPutAllowed
    or byte [uFault], 8
    jmp short uPutFull
uPutAllowed:
    mov al, ah
    mov bx, [uTxHead]
    mov ah, bl
    inc ah
    and ah, 127
    cmp ah, bh
    je short uPutFull
    xor bh, bh
    add bx, uTxBuf
    mov [bx], al
    mov [uTxHead], ah
    dec dx
    dec dx
    mov al, 7
    out dx, al
    pop dx
    pop bx
    popf
    clc
    ret
uPutFull:
    pop dx
    pop bx
    popf
    stc
    ret
uIdle:
    pushf
    cli
    push dx
    cmp word [uActive], 1
    jne short uNotIdle
    mov ax, [uTxHead]
    cmp al, ah
    jne short uNotIdle
    mov dx, [uBase]
    add dx, 5
    in al, dx
    mov ah, al
    and ah, 0x1e
    je short uIdleStatusOK
    or [uLine], ah
    or byte [uFault], 1
    jmp short uNotIdle
uIdleStatusOK:
    ; Preserve LSR in AL so the maintenance handoff can also reject RX.
    mov ah, al
    and ah, 0x60
    cmp ah, 0x60
    jne short uNotIdle
    pop dx
    popf
    clc
    ret
uNotIdle:
    pop dx
    popf
    stc
    ret

; An unclaimed IRQ chains to the previous vector with original registers and
; flags. A claimed interrupt sends one EOI after bounded UART servicing.
uISR:
    pushf
    push ax
    push bx
    push cx
    push dx
    push ds
    push cs
    pop ds
    mov dx, [uBase]
    inc dx
    inc dx
    in al, dx
    mov ch, al
    and al, 1
    je short uIRQClaim
    pop ds
    pop dx
    pop cx
    pop bx
    pop ax
    popf
    jmp far [cs:uPrev]
uIRQClaim:
    inc dx
    in al, dx
    test al, 0x80
    je short uIRQDataMode
    or byte [uFault], 8
    jmp near uIRQDone
uIRQDataMode:
    ; CH keeps the IIR cause across LSR and data reads, CL the IRQ budget.
    mov cl, 32
uIRQNext:
    and ch, 15
    ; Prioritize line status and incoming bytes before output.
    mov dx, [uBase]
    add dx, 5
    in al, dx
    mov ah, al
    and al, 0x1e
    je short uNoLineError
    or [uLine], al
    or byte [uFault], 1
uNoLineError:
    and ah, 1
    je short uNoRX
    sub dx, 5
    in al, dx
    mov bx, [uRxHead]
    mov ah, bl
    inc ah
    and ah, 127
    cmp ah, bh
    je short uRxOverflow
    xor bh, bh
    add bx, uRxBuf
    mov [bx], al
    mov [uRxHead], ah
    ; The initial IIR read may already have acknowledged TX empty. If an
    ; RX byte arrived between IIR and LSR, service that saved TX cause too.
    cmp ch, 2
    jne short uIRQAgain
    inc dx
    inc dx
    jmp short uIRQTransmit
uRxOverflow:
    or byte [uFault], 2
    jmp short uIRQAgain
uNoRX:
    ; Reading IIR can acknowledge THRE: use the saved cause.
    sub dx, 3
    cmp ch, 2
    je short uIRQTransmit
    cmp ch, 1
    je short uIRQDone
    or ch, ch
    jne short uIRQAgain
    add dx, 4
    in al, dx
    jmp short uIRQAgain
uIRQTransmit:
    mov ax, [uTxHead]
    cmp al, ah
    je short uTXDisable
    mov bl, ah
    xor bh, bh
    add bx, uTxBuf
    mov al, [bx]
    mov byte [bx], 0
    dec dx
    dec dx
    out dx, al
    inc ah
    and ah, 127
    mov [uTxTail], ah
    jmp short uIRQAgain
uTXDisable:
    dec dx
    mov al, 5
    out dx, al
uIRQAgain:
    mov dx, [uBase]
    inc dx
    inc dx
    in al, dx
    mov ch, al
    test al, 1
    je short uIRQRaised
    ; A 16550A may withdraw RDA with up to 13 bytes still in the
    ; FIFO. Once this IRQ is ours, drain below the threshold using
    ; LSR.DR. A C1 IIR with DR clear ends the visit in uNoRX.
    ; The first, unclaimed IIR still chains without reading LSR.
    cmp al, 0xc1
    jne short uIRQDone
uIRQRaised:
    dec cl
    je short uIRQBudget
    jmp near uIRQNext
uIRQBudget:
    test al, 1
    jne short uIRQDone
uIRQStuck:
    ; Persistent IRQ condition: stop its source so the foreground can close.
    or byte [uFault], 4
    mov dx, [uBase]
    inc dx
    xor al, al
    out dx, al
uIRQDone:
    mov dx, 0x20
    mov al, 0x20
    out dx, al
    pop ds
    pop dx
    pop cx
    pop bx
    pop ax
    popf
    iret
