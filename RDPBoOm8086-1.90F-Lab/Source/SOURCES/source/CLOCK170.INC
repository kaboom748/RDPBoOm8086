; The previous IRQ0 chain owns the hardware tick and EOI. A single
; private visit per BIOS tick bounds work even with a faster game PIT.
clockOnly:
ltPrior:
    dw 0,0
ltIRQ:
    db 0
ltMarking:
    db 0
ltDOSIdle:
    db 0
ltLastTick:
    dw 0
ltPicFree:
    mov dx, 0x20
    mov al, 0x0b
    out dx, al
    in al, dx
    mov ah, al
    mov al, 0x0a
    out dx, al
    or ah, ah
    ret
%ifdef APP190
; SET170C installs csSafeTick exclusively. Keep the shared timer pump.
%else
ltTick:
    pushf
    call far [cs:ltPrior]
    cli
    cmp byte [cs:idleLock], 0
    jne short ltIRQExit
    cmp byte [cs:driverBusy], 0
    jne short ltIRQExit
    push ax
    mov ax, [cs:lanTicks]
    cmp ax, [cs:ltLastTick]
    je short ltIRQPop
    mov [cs:ltLastTick], ax
    mov byte [cs:ltDOSIdle], 0
    push dx
    call ltPicFree
    pop dx
    jne short ltIRQPop
    inc byte [cs:ltIRQ]
    call lanPump
    dec byte [cs:ltIRQ]
ltIRQPop:
    pop ax
ltIRQExit:
    iret
%endif

; Networking has no dependency on INT 28h or a DOS call. The timer
; may execute between DOS calls, never inside the SYS or an RX commit.
lanPump:
    pushf
    cli
%ifdef APP190
    cmp byte [cs:trMode], 5
    je short lpDone
    cmp byte [cs:skArmed], 0
    jne short tmPump
%endif
    cmp byte [cs:lanSlot], 1
    je short lpDone
%ifdef APP190
tmPump:
%endif
    cmp byte [cs:idleLock], 0
    jne short lpDone
    call lanVisit
lpDone:
    popf
    ret
; The first DOS idle notification supplies the InDOS pointer for
; keyboard-status safety. Subsequent visits update only an idle hint
; and the explicit legacy idle / memory diagnostics. No packet work.
ltIndicate:
    mov byte [ltDOSIdle], 1
    cmp byte [lanWeb], 0
    je short liDone
    cmp word [ltDos], 0
    jne short liDone
    mov ah, 0x34
    int 0x21
    or bx, bx
    je short liDone
    mov ax, es
    inc ax
    cmp ax, 1
    jbe short liDone
%ifdef APP170F
    ; BX is nonzero, so validating the last byte also covers the
    ; preceding critical-error byte. Do not wrap past the 20-bit bus.
    mov ax, bx
    mov cl, 4
    shr ax, cl
    mov dx, es
    add ax, dx
    jb short liDone
%endif
    mov [ltDos+2], es
    mov [ltDos], bx
liDone:
%ifdef APP190
    ; Only publish the idle hint. The IRQ0 service owns serial admission.
    cmp byte [skBootWait], 1
    jne short liReturn
    cmp word [ltDos], 0
    je short liReturn
    inc byte [skBootWait]
liReturn:
%endif
    ret
