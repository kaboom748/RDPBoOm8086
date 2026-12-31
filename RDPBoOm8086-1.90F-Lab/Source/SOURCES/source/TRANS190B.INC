; Runtime transport selection. Never called from the framing parsers.
; The standard local RDPINFO writer has driverBusy set. Avoid any port
; change while a session or prompt, update, or receive callback owns it.
tmYielded:
%ifdef COM190
    ; No simultaneous LAN offer on the serial-only image.
%else
    db 0
%endif
tmWords:
    db 'TSTAAUTOACOMTLANTCOMTOFF'
tmModes:
%ifdef COM190
    ; COM190 accepts only 0 (configured), 4 (COM) and 5 (off).
    ; Keep the numeric indexes, but omit unreachable LAN captions.
    dw tmLegacy,tmLegacy,tmLegacy,tmLegacy,tmCom,tmOff
%else
    dw tmLegacy,tmAuto,tmComFirst,tmLan,tmCom,tmOff
%endif
tmLegacy:
    db 'Configured',0
%ifdef COM190
%else
tmAuto:
    db 'Auto (LAN first)',0
tmComFirst:
    db 'Auto (COM first)',0
tmLan:
    db 'LAN only',0
%endif
tmCom:
    db 'COM only',0
tmOff:
    db 'Off',0
tmPrefix:
    db 'KVM mode: ',0
tmLANPrefix:
%ifdef COM190
    ; No Ethernet code in COM190. TSTA always reports LAN off.
    db ' | LAN off | COM ',0
%else
    db ' | LAN ',0
tmCOMPrefix:
    db ' | COM ',0
tmWaiting:
    db 'waiting',0
tmAddress:
    db 'IP ready',0
tmDHCP:
    db 'DHCP',0
tmLost:
    db 'fault',0
tmNoLAN:
    db 'off',0
%endif
tmOffline:
    db 'LAN disabled.',13,10,0
skWaitText:
    db 'COM pending DOS idle and timer.',13,10,0
tmWaitCOM:
    db 'pending',13,10,0
tmBadCOM:
    db 'fault. Check SSTA.',13,10,0
tmIRQCOM:
    db 'off. IRQ in use.',13,10,0
tmPortBusy:
    db 'off. Check COM settings.',13,10,0
tmStaleCOM:
    db 'off. Data pending.',13,10,0
tmNoCOM:
    db 'off',13,10,0
tmYesCOM:
    db 'listening',13,10,0
tmLiveCOM:
    db 'session',13,10,0
tmBusy:
    db 'Busy. Disconnect first or use STOP and retry.',13,10,0
tmUnavailable:
    db 'Transport unavailable. Check boot options and COM/IRQ.',13,10,0

tmLocal:
%ifdef OPT190F
    call rbCommand
%else
    mov ax, [bx]
    and ax, 0xdfdf
    mov dx, [bx+2]
    and dx, 0xdfdf
%endif
    mov si, tmWords
    xor di, di
tmNext:
    cmp [si], ax
    jne short tmSkip
    cmp [si+2], dx
    je short tmMatch
tmSkip:
    add si, 4
    inc di
    cmp di, 6
    jb short tmNext
    clc
    ret
tmMatch:
    or di, di
    jne short tmSelect
    jmp near tmStatus
tmUnavailableNow:
    mov si, tmUnavailable
    jmp near skLocalPrint
tmBusyNow:
    mov si, tmBusy
    jmp near skLocalPrint
; Same busy gate for local mode changes and a maintenance loan.
tmOccupied:
    call skBusyIO
    or al, [skLive]
    or al, [vwState]
    ret
tmSelect:
    cmp di, 4
%ifdef COM190
    jb short tmUnavailableNow
%else
    jae short tmCheck
    cmp byte [skOnly], 0
    jne short tmUnavailableNow
%endif
tmCheck:
    call tmOccupied
    or al, [idleLock]
    or al, [pfActive]
    jne short tmBusyNow
    pushf
    cli
    cmp byte [lanSlot], 1
    jne short tmQuiet
    popf
    jmp short tmBusyNow
tmQuiet:
    ; DI holds the requested mode. Save it around either port operation.
    mov ax, di
    push cs
    pop es
%ifdef COM190
%else
    cmp al, 3
    je short tmQuietCOM
%endif
    cmp al, 5
    je short tmQuietCOM
    cmp byte [skArmed], 0
    je short tmTry
%ifdef COM190
%else
    cmp al, 4
    jne short tmCommit
%endif
    test byte [uFault], 8
    jne short tmFailed
    jmp short tmCommit
tmTry:
    ; Only an explicit local change may leave OFF or LAN-only.
    push di
    call trArmAllowed
    pop di
    jae short tmCommit
%ifdef COM190
%else
    cmp di, 4
    jne short tmCommit
%endif
tmFailed:
    popf
    jmp near tmUnavailableNow
tmQuietCOM:
    cmp byte [skArmed], 0
    je short tmCommit
    push di
    call skRelease
    pop di
    jb short tmFailed
tmCommit:
    ; trMode and the one-shot skBootWait are adjacent.
    mov ax, di
%ifdef COM190
    mov [trMode], ax
%else
    xchg ax, [trMode]
    mov byte [tmYielded], 0
    cmp byte [lanOwner], 2
    jne short tmDone
    cmp byte [trMode], 4
    jb short tmReturning
    ; Existing packet driver handles remain valid. Refuse new frames
    ; and discard an unprocessed old packet without opening the slot.
    mov byte [lanSlot], 3
    jmp short tmDone
tmReturning:
    cmp al, 4
    jb short tmDone
    ; A suspended lease is never trusted on return. Static IP persists.
    cmp byte [leaseState], 0
    je short tmRestarted
    call leaseRestart
tmRestarted:
    mov byte [lanSlot], 0
%endif
tmDone:
    popf
tmStatus:
    mov ah, 15
    int 0x10
    mov bl, 7
    mov si, tmPrefix
    call ipPrint
    xor ax, ax
    mov al, [trMode]
    shl ax, 1
    add ax, tmModes
    xchg ax, si
    mov si, [si]
    call ipPrint
    mov si, tmLANPrefix
    call ipPrint
%ifdef COM190
%else
    mov si, tmNoLAN
    cmp byte [trMode], 4
    jae short tmShowLAN
    cmp byte [skOnly], 0
    jne short tmShowLAN
    mov si, tmLost
    cmp byte [lanOwner], 3
    je short tmShowLAN
    mov si, tmWaiting
    cmp byte [lanOwner], 2
    jne short tmShowLAN
    mov si, tmDHCP
    cmp byte [lanIP], 0
    je short tmShowLAN
    mov si, tmAddress
tmShowLAN:
    call ipPrint
    mov si, tmCOMPrefix
    call ipPrint
%endif
    mov si, tmWaitCOM
    cmp byte [skBootWait], 0
    jne short tmShowCOM
    cmp byte [skArmed], 0
    jne short tmCheckFault
    mov si, tmNoCOM
    call skModeBlocksCOM
    je short tmShowCOM
    mov al, [uReason]
    or al, al
    je short tmShowCOM
    mov si, tmIRQCOM
    cmp al, 2
    je short tmShowCOM
    mov si, tmStaleCOM
    cmp byte [uStale], 1
    je short tmShowCOM
    mov si, tmPortBusy
    jmp short tmShowCOM
tmCheckFault:
    mov si, tmBadCOM
    cmp byte [uFault], 0
    jne short tmShowCOM
    mov si, tmYesCOM
    cmp byte [skLive], 0
    je short tmShowCOM
    mov si, tmLiveCOM
tmShowCOM:
    jmp near skLocalPrint

%ifdef COM190
%else
; Recovery only. The old UART ISR must remain resident if another
; driver has chained over it. Expose no serial endpoint to RDPCON.
; Route only the normal snapshot and LAN update IOCTLs. No /APPLY,
; COM loan, diagnostic benchmark or UART fallback during quarantine.
tmFaultIO:
    cmp byte [trMode], 3
    ja short tmRejectIO
    cmp byte [skLive], 0
    jne short tmRejectIO
    cmp byte [lanOwner], 2
    jne short tmRejectIO
    cmp byte [lanWeb], 1
    jne short tmRejectIO
    test byte [uFault], 8
    je short tmRejectIO
    mov cx, [es:bx+18]
    cmp cx, 77
    jne short tmOnlyMAJ
    cmp al, 12
    jne short tmInfo
    mov di, [es:bx+14]
    cmp di, 65459
    ja short tmRejectIO
    push es
    mov es, [es:bx+16]
    mov dx, [es:di+8]
    or dl, [es:di+10]
    pop es
    or dx, dx
    jne short tmRejectIO
tmInfo:
    jmp near regularInfo
tmOnlyMAJ:
    cmp cx, 4
    je short tmChecked
    cmp cx, 512
    jne short tmRejectIO
tmChecked:
    jmp near benchIO
tmRejectIO:
    jmp near ioBad

; Local IOCTL 4403h. Transfer only a dedicated idle KVM listener.
; An interrupted utility leaves COM released. Manual SCOM still works.
tmLoaned:
    db 0
tmLoan:
    cmp al, 12
    jne short tmRejectIO
    test byte [uFault], 8
    jne short tmBad
    cmp byte [trMode], 3
    jae short tmBad
    ; tmBad restores ES:BX from reqOff. The driver restores the caller's
    ; ES on successful return.
    les di, [es:bx+14]
    cmp di, 65530
    ja short tmBad
    mov ax, [es:di]
    mov cx, [es:di+2]
    mov dx, [es:di+4]
    cmp ax, 0x4252
    jne short tmBad
    cmp cx, 0x314d
    jne short tmBad
    cmp byte [idleLock], 0
    jne short tmBad
    cmp dx, 0x464f
    je short tmGive
    cmp dx, 0x4e4f
    jne short tmBad
    cmp byte [skArmed], 1
    jne short tmBad
    call tmOccupied
    je short tmCheckPort
tmBad:
    les bx, [reqOff]
    jmp near ioBad
tmCheckPort:
    pushf
    cli
    call skOwn
    jb short tmNoPort
    cmp byte [slRxState], 0
    jne short tmNoPort
    call uIdle
    jb short tmNoPort
    cmp al, 0x60
    jne short tmNoPort
    mov ax, [uRxHead]
    cmp al, ah
    jne short tmNoPort
    call skRelease
    jb short tmNoPort
    mov byte [tmLoaned], 1
    popf
    ret
tmNoPort:
    popf
    jmp short tmBad
tmGive:
    cmp byte [tmLoaned], 1
    jne short tmBad
    mov byte [tmLoaned], 0
    call skTryArm
    jb short tmBad
    ret
%endif

; 1.90D startup. Only the idle marker may advance 1 -> 2.
; The timer must see the same vector on two successive eligible
; visits. Each change restarts the observation, never a takeover.
; The first actual uOpen attempt consumes the request, even on refusal.
skObserved:
    dw 0,0
skDeferred:
    cmp byte [ltIRQ], 1
    jne short skDeferExit
    cmp byte [idleLock], 1
    jne short skDeferExit
    call skBusyIO
    or al, [driverBusy]
    jne short skDeferExit
    cmp byte [lanSlot], 1
    je short skDeferExit
    cmp byte [skArmed], 0
    jne short skCancelBoot
    call skModeBlocksCOM
    je short skCancelBoot
    mov bx, 0x30
    cmp word [uart], 2
    jne short skObserve
    mov bx, 0x2c
skObserve:
    pushf
    cli
    push es
    xor ax, ax
    mov es, ax
    mov ax, [es:bx]
    mov dx, [es:bx+2]
    pop es
    cmp byte [skBootWait], 3
    jne short skNote
    cmp [skObserved], ax
    jne short skNote
    cmp [skObserved+2], dx
    jne short skNote
    mov byte [skBootWait], 0
    ; Keep IF clear through uOpen's existing IRQ, IER and line checks.
    ; Called on the serialized timer stack. No DOS or BIOS calls.
    call skLockedArm
    popf
    ret
skNote:
    mov [skObserved], ax
    mov [skObserved+2], dx
    mov byte [skBootWait], 3
    popf
skDeferExit:
    ret
skCancelBoot:
    mov byte [skBootWait], 0
    ret
