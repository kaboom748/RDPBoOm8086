; Full 1.55. One locally approved button sample for a foreground
; INT 33h AX=3 application. No simulated move, drag or callback.
; mcStatus = 40h awaiting one read, 20h returned, 10h discarded.
; mcOld remains outside the connection state. If a later owner is
; above us, its chain must remain callable. Never stack a second adapter.
mcOld:
    dw 0,0
mcBlocked:
    db 0
; The pending report's coordinate words hold the original INT 33h
; vector until rmReport replaces them with the physical position.
; Called with ES=0. ZF set if both halves still match.
mcDriver:
    mov ax, [es:204]
    cmp ax, [di+2]
    jne short mcMismatch
    mov ax, [es:206]
    cmp ax, [di+4]
mcMismatch:
    ret
mcArm:
    mov al, [mcBlocked]
    or al, [mcStatus]
    jne short mcReject
    pushf
    cli
    xor ax, ax
    mov es, ax
    call mcDriver
    jne short mcChangedOwner
    ; AX still holds the verified original driver segment.
    mov [mcOld+2], ax
    mov ax, mcButton
    xchg ax, [es:204]
    mov [mcOld], ax
%ifdef FULL170
    mov [es:206], cs
%else
    mov ax, cs
    mov [es:206], ax
%endif
    push cs
    pop es
    mov byte [mcStatus], 64
    or byte [di], 64
    popf
    jmp near rmReport
mcChangedOwner:
    push cs
    pop es
    popf
mcReject:
    jmp near rmRefuse

; DS=CS. No DOS, BIOS, device calls or stack switch on this path.
; A replacement handler wins. In that case our inactive entry passes
; every call to its predecessor for the rest of this boot.
mcCancel:
    pushf
    cli
    cmp byte [mcStatus], 64
    jne short mcDone
    mov byte [mcStatus], 16
    push es
%ifdef FULL170
    call mtOwner
    jne short mcNewOwner
%else
    xor ax, ax
    mov es, ax
    mov ax, cs
    cmp [es:206], ax
    jne short mcNewOwner
    cmp word [es:204], mcButton
    jne short mcNewOwner
%endif
    ; Copy both words while interrupts remain disabled. POPF below
    ; restores the caller direction flag even on an interrupt stack.
    push si
    push di
    mov si, mcOld
    mov di, 204
    cld
    movsw
    movsw
    pop di
    pop si
    jmp short mcLeave
mcNewOwner:
    mov byte [mcBlocked], 1
mcLeave:
    pop es
mcDone:
    popf
mcEnd:
    ret

; Invoked by the existing stop check on every BIOS timer tick.
; A stalled DOS idle loop cannot leave a click waiting indefinitely.
mcTimer:
    cmp byte [cs:mcStatus], 64
    jne short mcEnd
    push ds
    push cs
    pop ds
    cmp byte [vwStop], 0
    jne short mcDrop
    call mcAge
    jb short mcSafe
mcDrop:
    call mcCancel
mcSafe:
    pop ds
    ret

; Pass unrelated calls through unchanged. The physical driver always
; supplies live position, buttons and wheel data. Only the low button
; bits of one foreground poll can change, never the physical driver.
mcButton:
    pushf
    cmp ax, 3
    jne short mcPass
    cmp byte [cs:mcStatus], 64
    jne short mcPass
    cmp byte [cs:idleLock], 0
    je short mcRead
mcPass:
    popf
    jmp far [cs:mcOld]
mcRead:
    popf
    pushf
    call far [cs:mcOld]
    cli
    push ax
    push es
    push ds
    push cs
    pop ds
    call vwModifiers
%ifdef FULL170
    cmp byte [mcStatus], 64
    je short mtEnter
    jmp near mcReturn
mtEnter:
%else
    cmp byte [mcStatus], 64
    jne short mcReturn
%endif
%ifdef FULL170
%include "DRAG170.INC"
%else
    call mcCancel
    cmp byte [mcBlocked], 0
    jne short mcReturn
    cmp word [vwState], 3
    jne short mcReturn
    push di
    push si
    mov si, tdSource
    call vtBDA
    pop si
    pop di
    jne short mcReturn
    call mcStationary
    jne short mcReturn
    or bl, [rmX]
    mov byte [mcStatus], 32
%endif
mcReturn:
    pop ds
    pop es
    pop ax
    iret

; Shared age and local-priority checks for keyboard, movement and click.
mcAge:
%ifdef APP170H
    cmp byte [agExpired], 0
    je short agAgeClock
    mov ax, 10
    cmp ax, 10
    ret
agAgeClock:
    ; Snapshot and subtract both clock words atomically against IRQs.
    ; Preserve DX/CX for mouse coordinates and restore the caller's IF.
    push dx
    pushf
    cli
    mov ax, [lanTicks]
    mov dx, [lanTicks+2]
    sub ax, [rkTick]
    sbb dx, [rkTickHigh]
    popf
    or dx, dx
    jne short mcAgeOld
    cmp ax, 10
    pop dx
    ret
mcAgeOld:
    mov ax, 10
    cmp ax, 10
    pop dx
    ret
%else
    mov ax, [lanTicks]
    sub ax, [rkTick]
    cmp ax, 10
    ret
%endif
mcStationary:
    cmp cx, [rmRequest]
    jne short mcChanged
    cmp dx, [rmRequest+2]
    jne short mcChanged
    mov al, 7
    and al, bl
mcChanged:
    ret
