; WEB-only foreground IOCTL 4403h. RBA1 + static profile or RBD1 +
; 24 zeros to restart DHCP. There is no CONFIG.SYS write. The
; application displays the proposed address before this call. A physical
; F10 make/break through a BIOS-certified INT 15h/4Fh is mandatory.
; This blocks the DOS caller and LAN servicing only during confirmation.
apDHCP:
    db 0
apProfile:
    times 24 db 0
apStart:
    dw 0,0
apLast:
    dw 0
apOldAudio:
    db 0
apOldArmed:
    db 0
apOldRelay:
    db 0
apHook:
    db 0
apResult:
    db 0

apApply:
    push es
    push bx
    cmp al, 12
    jne short apBadPayload
    les si, [es:bx+14]
    ; Last legal 28-byte payload starts at offset FFE4h.
    cmp si, 65508
    ja short apBadPayload
    cmp word [es:si], 0x4252
    jne short apBadPayload
    mov byte [apDHCP], 0
    cmp word [es:si+2], 0x3141
    je short apMagic2
    cmp word [es:si+2], 0x3144
    jne short apBadPayload
    ; Legacy static /WEB reused DHCP code for its private stack.
    cmp word [lanStackTop], leaseEnd
    je short apBadPayload
    inc byte [apDHCP]
apMagic2:
    add si, 4
    push ds
    push es
    pop ds
    push cs
    pop es
    mov di, apProfile
    mov cx, 12
    rep movsw
    pop ds
    cmp byte [apDHCP], 0
    je short apStatic
    mov si, apProfile
    mov cx, 12
apZeros:
    lodsw
    or ax, ax
    jne short apBadPayload
    loop apZeros
    jmp short apProfileOK
apStatic:
    call apValidate
    jae short apProfileOK
apBadPayload:
    jmp near apReject
apProfileOK:
    ; Never enable interrupts on behalf of an IRQ-disabled caller.
    pushf
    pop ax
    test ah, 2
    je short apBadPayload
    pushf
    cli
    call apGuard
    jb short apRestoreFlags
    mov al, [idleLock]
    or al, [lanSlot]
    je short apSlotOK
apRestoreFlags:
    popf
    jmp short apBadPayload
apSlotOK:
    mov byte [lanSlot], 3
    mov byte [idleLock], 1
    mov [lanSS], ss
    mov [lanSP], sp
    mov ax, cs
    mov ss, ax
    mov sp, [lanStackTop]
    mov al, [popAudio]
    mov [apOldAudio], al
    mov al, [popArmed]
    mov [apOldArmed], al
    mov al, [ldRelayed]
    mov [apOldRelay], al
    xor ax, ax
    mov [popAudio], al
    mov [popArmed], al
    mov byte [ldRelayed], 1
    mov [apHook], ax
    call leOpen
    cmp byte [leState], 1
    je short apHooked
    jmp near apClosed
apHooked:
    mov byte [apHook], 1
    call benchNow
    mov [apStart], ax
    mov [apStart+2], dx
    mov [apLast], ax
    xor cx, cx
    mov di, 256
    sti
apWait:
    call benchNow
    cmp ax, [apLast]
    je short apSameTick
    mov [apLast], ax
    xor cx, cx
    mov di, 256
apSameTick:
    sub ax, [apStart]
    sbb dx, [apStart+2]
    or dx, dx
    jne short apClose
    cmp ax, 546
    jae short apClose
    cmp ax, 22
    jb short apStillEarly
    mov byte [popArmed], 1
apStillEarly:
    cmp byte [leState], 5
    je short apClose
    cmp byte [leState], 4
    jne short apStall
    mov byte [apResult], 1
    jmp short apClose
apStall:
    dec cx
    jne short apWait
    dec di
    jne short apWait
    ; A frozen clock must not hang DOS indefinitely. This fallback is
    ; instruction-count based and does not claim a wall-clock duration.
apClose:
    cli
    xor ax, ax
    mov es, ax
    cmp word [es:84], leLocal
    jne short apLostHook
    mov ax, cs
    cmp [es:86], ax
    je short apOwnHook
apLostHook:
    mov byte [apResult], 0
apOwnHook:
    call leClose
    mov byte [apHook], 0
apClosed:
    push cs
    pop es
    mov al, [apOldAudio]
    mov [popAudio], al
    mov al, [apOldArmed]
    mov [popArmed], al
    mov al, [apOldRelay]
    mov [ldRelayed], al
    cmp byte [apResult], 1
    jne short apUnlock
    call apGuard
    jae short apCommit
    mov byte [apResult], 0
    jmp short apUnlock
apCommit:
    ; Under CLI: the original address and the complete diagnostic profile
    ; change together. A current packet was never held while we waited.
    cmp byte [apDHCP], 0
    je short apCommitStatic
    call leaseRestart
    mov byte [modeIP], 68
    jmp short apUnlock
apCommitStatic:
    ; This only touches the lease overlay when it is retained.
    cmp word [lanStackTop], leaseEnd
    je short apStaticOnly
    mov byte [leasePhase], 0
apStaticOnly:
    mov byte [leaseState], 0
    xor ax, ax
    mov di, serverIP
    mov cx, 4
    rep stosw
    mov si, apProfile
    mov di, lanIP
    movsw
    movsw
    mov si, apProfile
    mov di, savedIP
    mov cx, 12
    rep movsw
    mov byte [modeIP], 83
apUnlock:
    xor ax, ax
    mov [idleLock], al
    mov [lanSlot], al
    mov ss, [cs:lanSS]
    mov sp, [cs:lanSP]
    popf
    cmp byte [apResult], 1
    jne short apReject
    pop bx
    pop es
    ret
apReject:
    pop bx
    pop es
    jmp near ioBad

; Caller has disabled interrupts. Reject unverified BIOSes, a changed
; packet vector, any owner/session or a port still in use.
apGuardEarly:
    stc
    ret
apGuard:
    cmp byte [lanOwner], 2
    jne short apGuardEarly
    cmp byte [lanWeb], 1
    jne short apGuardEarly
    cmp byte [trMode], 3
    jae short apGuardEarly
    cmp byte [leaseState], 0
    je short apStackOK
    cmp word [lanStackTop], leaseEnd
    je short apGuardEarly
apStackOK:
    ; The caller holds CLI. Both UART flags must be zero. No partial
    ; handoff may have an active transport or an approval in progress.
    mov ax, [skArmed]
    or al, ah
    or al, [tcpState]
    or al, [umMode]
    or al, [vwState]
    or al, [pfActive]
    jne short apGuardFail
    cmp byte [pfAT], 1
    jne short apGuardFail
    mov ax, [leOld+2]
    or al, ah
    or al, [leState]
    or al, [apHook]
    jne short apGuardFail
    ; IRQ1 must already be enabled; do not reprogram the PIC for consent.
    mov dx, 0x21
    in al, dx
    test al, 2
    jne short apGuardFail
    ; No already queued synthetic or physical BIOS word may be used.
    call rbBdaKeys
    jne short apGuardFail
    call packetGet
    cmp bx, [lanVector]
    jne short apGuardFail
    cmp ax, [lanVector+2]
    jne short apGuardFail
    push cs
    pop es
    clc
    ret
apGuardFail:
    push cs
    pop es
    stc
    ret

; Validate a unicast address and contiguous /8..30 host mask. SYS uses
; only IP directly; the rest of the validated EXE profile is diagnostic.
apValidate:
    mov al, [apProfile]
    dec ax
    cmp al, 223
    jae short apInvalid
    cmp al, 126
    je short apInvalid
    mov si, apProfile+4
    call rbMask
    jb short apInvalid
    xor bx, bx
    mov si, apProfile
    mov di, apProfile+4
    mov cx, 4
apHostByte:
    mov al, [di]
    xor al, 255
    mov ah, [si]
    and ah, al
    or bl, ah
    ; The opposite host bits are the complement within AL.
    xor ah, al
    or bh, ah
    inc si
    inc di
    loop apHostByte
    or bl, bl
    je short apInvalid
    or bh, bh
    je short apInvalid
    clc
    ret
apInvalid:
    stc
    ret
