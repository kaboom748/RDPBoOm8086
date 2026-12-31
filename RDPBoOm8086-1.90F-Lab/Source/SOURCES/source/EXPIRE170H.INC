; Standalone 8086 experiment: reject expired, unprocessed input from the
; serialized IRQ0 LAN visit. Linked only in the 1.70H candidate.
;
; DS=ES=CS, DF clear, idleLock=1, ltIRQ=1, lanSlot=3. Carry means a
; reply took the TCP transmitter. No BIOS, DOS, or mouse-driver calls.
; A successful enqueue is never reported: expired keys receive Bn and
; mouse requests receive the protocol's all-zero unavailable report.
;
; A pending click/drag receipt (mcStatus nonzero, or FE01) is left to the
; existing foreground path: its exact outcome cannot be reconstructed
; from IRQ0 without fabricating mouse status or losing an edge.
%ifdef OPT190F
; ZF set = the common timer and viewer checks passed. This helper
; touches flags only and is called twice for a changed lock state.
rbVisit:
    cmp byte [ltIRQ], 1
    jne short rbVisitDone
    cmp byte [idleLock], 1
    jne short rbVisitDone
%ifdef APP181
    cmp byte [skLive], 1
    je short skExOwner
%endif
    cmp byte [lanSlot], 3
    jne short rbVisitDone
    cmp byte [lanOwner], 2
    jne short rbVisitDone
%ifdef APP181
skExOwner:
%endif
    cmp byte [lanWeb], 1
    jne short rbVisitDone
    cmp byte [tcpState], 6
    jne short rbVisitDone
    cmp byte [vwState], 3
    jne short rbVisitDone
    cmp byte [vwApproved], 1
    jne short rbVisitDone
    cmp byte [tdAccess], 1
    jne short rbVisitDone
rbVisitDone:
    ret
exExpire:
    call rbVisit
    je short exStageB
    clc
    ret
%else
exExpire:
    cmp byte [ltIRQ], 1
    jne short exNoA
    cmp byte [idleLock], 1
    jne short exNoA
%ifdef APP181
    cmp byte [skLive], 1
    je short skExOwner
%endif
    cmp byte [lanSlot], 3
    jne short exNoA
    cmp byte [lanOwner], 2
    jne short exNoA
%ifdef APP181
skExOwner:
%endif
    cmp byte [lanWeb], 1
    jne short exNoA
    cmp byte [tcpState], 6
    jne short exNoA
    cmp byte [vwState], 3
    jne short exNoA
    cmp byte [vwApproved], 1
    jne short exNoA
    cmp byte [tdAccess], 1
    jne short exNoA
    jmp short exStageB
exNoA:
    clc
    ret
%endif
exStageB:
    cmp byte [rkMode], 2
    jne short exNoB
    cmp byte [wsKeyText], 0
    je short exNoB
%ifdef OPT190F
    mov al, [umMode]
    or al, [pfSent]
%else
    cmp byte [umMode], 0
    jne short exNoB
    cmp byte [pfSent], 0
%endif
    jne short exNoB
%ifdef APP181
    cmp byte [skLive], 1
    jne short skExStandard
    cmp byte [txState], 2
    je short skExReply
skExStandard:
%endif
    cmp byte [txState], 0
    jne short exNoB
%ifdef APP181
skExReply:
%endif
    cmp word [tcpCtlUsed], 0
    jne short exNoB
    cmp word [vwWindow], 8
    jb short exNoB
    cmp word [ntActive], 0x0101
    jne short exNoB
    jmp short exStageC
exNoB:
    clc
    ret
exStageC:
    mov ax, [rkWord]
    or ax, ax
    je short exNoC
    cmp ax, 0xfe01
    je short exNoC
    cmp ah, 254
    jne short exAge
    cmp byte [mcStatus], 0
    jne short exNoC
exAge:
    call mcAge
    jb short exNoC
    call vgDescriptor
    jb short exNoC
    call vwCheck
    jb short exNoC
    jmp short exTake
exNoC:
    clc
    ret
exTake:
%ifdef APP170I
    push bx
    mov bx, dgExpired
    call dgCount
    pop bx
%endif
    ; Preserve STOP and ownership against a nested timer until the
    ; outstanding word is taken. A later STOP still wins in tcpReplay.
    pushf
    cli
    cmp byte [vwStop], 0
    jne short exLeave
    xor ax, ax
    xchg ax, [rkWord]
    or ax, ax
    je short exLeave
    cmp ah, 254
    je short exMouse
    push es
    mov ax, 0x40
    mov es, ax
    call rkLocks
    pop es
%ifdef OPT190F
    mov bl, 66
    call rbKeyFrame
    mov [tcpUsed], ax
%else
    mov [rkFlags], al
    add al, 48
    mov ah, al
    mov al, 66
    mov di, tcpStore
    mov bx, 0x0281
    mov [di], bx
    mov [di+2], ax
    mov word [tcpUsed], 4
%endif
    popf
    call tcpLiveSend
    stc
    ret
exMouse:
    mov di, tcpStore
    mov word [di], 0x0682
    xor ax, ax
    mov [di+2], ax
    mov [di+4], ax
    mov [di+6], ax
    mov word [tcpUsed], 8
    popf
    call tcpLiveSend
    stc
    ret
exLeave:
    popf
    clc
    ret
