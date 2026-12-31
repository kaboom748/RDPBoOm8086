%ifdef OPT190F
; Resident status visits. Keep both the cheap initial sample and the
; second check under CLI. DL holds the sampled flags across rbLockReady.
; The four-byte K reply is identical to the initial lock report.
khLocks:
    call rbLockReady
    jb short khLocksNoC
khLocksSample:
    push es
    call rbStopChord
    je short khLocksStopEarly
    call rkLocks
    pop es
    cmp al, [rkFlags]
    je short khLocksNoC
    push ax
    call vgDescriptor
    pop ax
    jb short khLocksNoC
    mov dl, al
    jmp short khLocksAtomic
khLocksStopEarly:
    pop es
    mov byte [vwStop], 1
khLocksNoC:
    clc
    ret
khLocksAtomic:
    pushf
    cli
    call rbLockReady
    jb short khLocksAbortC
    cmp word [tdSource+8], 1
    jne short khLocksAbortC
khLocksPage:
    ; Recheck actual BDA page, geometry and CRTC base under CLI.
    call pfValid
    jne short khLocksAbortC
    push es
    call rbStopChord
    je short khLocksStopAtomic
    call rkLocks
    pop es
    cmp al, dl
    jne short khLocksAbortC
    cmp al, [rkFlags]
    je short khLocksAbortC
khLocksPublish:
    popf
    ; The serialized visit retains the TCP slot after the atomic sample.
    ; Honor a STOP latched as interrupts were restored before publishing.
    cmp byte [vwStop], 0
    je short khLocksPublishNow
    clc
    ret
khLocksPublishNow:
    jmp near ihReport
khLocksStopAtomic:
    mov byte [vwStop], 1
    pop es
khLocksAbortC:
    popf
    clc
    ret

; CF=0 only for an approved viewer with a free output slot. Do not
; modify the keyboard queue or timer here. The caller owns idleLock.
rbLockReady:
    call rbVisit
    jne short rbLockNo
    cmp byte [rkMode], 2
    jne short rbLockNo
    mov ax, [rkWord]
    or ax, [tcpCtlUsed]
    or al, ah
    or al, [mcStatus]
    or al, [umMode]
    or al, [pfSent]
    or al, [txState]
    or al, [vwStop]
    jne short rbLockNo
    cmp byte [wsKeyText], 0
    je short rbLockNo
    cmp word [vwWindow], 4
    jb short rbLockNo
    cmp word [ntActive], 0x0101
    jne short rbLockNo
    ; Matching CMP cleared CF.
    ret
rbLockNo:
    stc
    ret
%else
; Experimental timer-only lock reporting, linked only in 1.70H.
; DS=ES=CS, DF clear, called from the serialized LAN timer visit.
; Full descriptor arithmetic is performed with interrupts enabled.
; A short atomic recheck validates the live page, STOP and pending work.
; Carry set means a K report used the transmitter. No DOS or BIOS calls.
khLocks:
    cmp byte [ltIRQ], 1
    jne short khLocksNoA
    cmp byte [idleLock], 1
    jne short khLocksNoA
%ifdef APP181
    cmp byte [skLive], 1
    je short skLockVisit
%endif
    cmp byte [lanSlot], 3
    jne short khLocksNoA
    cmp byte [lanOwner], 2
    jne short khLocksNoA
%ifdef APP181
skLockVisit:
%endif
    cmp byte [lanWeb], 1
    jne short khLocksNoA
    cmp byte [tcpState], 6
    jne short khLocksNoA
    cmp byte [vwState], 3
    jne short khLocksNoA
    cmp byte [vwApproved], 1
    jne short khLocksNoA
    cmp byte [tdAccess], 1
    jne short khLocksNoA
    jmp short khLocksCheck
khLocksNoA:
    clc
    ret
khLocksCheck:
    cmp byte [rkMode], 2
    jne short khLocksNoB
    cmp word [rkWord], 0
    jne short khLocksNoB
    cmp byte [mcStatus], 0
    jne short khLocksNoB
    cmp byte [wsKeyText], 0
    je short khLocksNoB
    cmp byte [umMode], 0
    jne short khLocksNoB
    cmp byte [pfSent], 0
    jne short khLocksNoB
    cmp byte [txState], 0
    jne short khLocksNoB
    cmp word [tcpCtlUsed], 0
    jne short khLocksNoB
    cmp word [vwWindow], 4
    jb short khLocksNoB
    cmp word [ntActive], 0x0101
    jne short khLocksNoB
    cmp byte [vwStop], 0
    jne short khLocksNoB
    jmp short khLocksSample
khLocksNoB:
    clc
    ret
khLocksSample:
    push es
    mov ax, 0x40
    mov es, ax
    mov al, [es:23]
    and al, 7
    cmp al, 7
    je short khLocksStopEarly
    call rkLocks
    pop es
    cmp al, [rkFlags]
    je short khLocksNoC
    push ax
    call vgDescriptor
    pop ax
    jb short khLocksNoC
    mov dl, al
    jmp short khLocksAtomic
khLocksStopEarly:
    pop es
    mov byte [vwStop], 1
khLocksNoC:
    clc
    ret
khLocksAtomic:
    pushf
    cli
    cmp byte [ltIRQ], 1
    jne short khLocksAbortA
    cmp byte [idleLock], 1
    jne short khLocksAbortA
%ifdef APP181
    cmp byte [skLive], 1
    je short skLockCommit
%endif
    cmp byte [lanSlot], 3
    jne short khLocksAbortA
    cmp byte [lanOwner], 2
    jne short khLocksAbortA
%ifdef APP181
skLockCommit:
%endif
    cmp byte [lanWeb], 1
    jne short khLocksAbortA
    cmp byte [tcpState], 6
    jne short khLocksAbortA
    ; vwStop follows vwState; both must be clear/active together.
    cmp word [vwState], 3
    jne short khLocksAbortA
    cmp byte [vwApproved], 1
    jne short khLocksAbortA
    jmp short khLocksAtomicB
khLocksAbortA:
    popf
    clc
    ret
khLocksAtomicB:
    cmp byte [rkMode], 2
    jne short khLocksAbortB
    cmp word [rkWord], 0
    jne short khLocksAbortB
    cmp byte [mcStatus], 0
    jne short khLocksAbortB
    cmp byte [wsKeyText], 0
    je short khLocksAbortB
    cmp byte [umMode], 0
    jne short khLocksAbortB
    cmp byte [pfSent], 0
    jne short khLocksAbortB
    cmp byte [txState], 0
    jne short khLocksAbortB
    cmp word [tcpCtlUsed], 0
    jne short khLocksAbortB
    cmp word [vwWindow], 4
    jb short khLocksAbortB
    cmp word [ntActive], 0x0101
    jne short khLocksAbortB
    cmp word [tdSource+8], 1
    jne short khLocksAbortB
    jmp short khLocksPage
khLocksAbortB:
    popf
    clc
    ret
khLocksPage:
    ; Recheck actual BDA page, geometry and CRTC base under CLI.
    call pfValid
    jne short khLocksAbortC
    push es
    mov ax, 0x40
    mov es, ax
    mov al, [es:23]
    and al, 7
    cmp al, 7
    je short khLocksStopAtomic
    call rkLocks
    pop es
    cmp al, dl
    jne short khLocksAbortC
    cmp al, [rkFlags]
    je short khLocksAbortC
khLocksPublish:
    popf
    ; The serialized visit retains the TCP slot after the atomic sample.
    ; Honor a STOP latched as interrupts were restored before publishing.
    cmp byte [vwStop], 0
    je short khLocksPublishNow
    clc
    ret
khLocksPublishNow:
    mov [rkFlags], al
    add al, 48
    mov ah, al
    mov al, 75
    mov di, tcpStore
    mov bx, 0x0281
    mov [di], bx
    mov [di+2], ax
    mov word [tcpUsed], 4
    call tcpLiveSend
    stc
    ret
khLocksStopAtomic:
    mov byte [vwStop], 1
    pop es
khLocksAbortC:
    popf
    clc
    ret

%endif
