; Foreground service. No DOS calls or physical key reads in the
; scheduler. An authenticated prompt may consume its local F10 or Esc.
%ifdef APP170D
; A program may put its own handler above ours. Once it has passed a
; status call to us, nested BIOS requests must not re-enter that handler.
; Invoke the previously saved BIOS path with a real interrupt frame.
%ifdef APP170E
%include "LOCAL170.INC"
%endif
ldRelayed:
    db 0
ldKey:
    pushf
    cmp byte [cs:ldRelayed], 0
    je short ldNormal
    cli
    call far [cs:ltOld]
    ret
ldNormal:
    popf
    int 0x16
    ret
%endif
ltOld:
    dw 0,0
ltDos:
    dw 0,0
ltWhen:
    dw 0
ltPoll:
%ifdef APP190
    pushf
    cmp byte [cs:trMode], 5
    je short ltChain
    cmp byte [cs:trMode], 4
    jne short trPoll
    cmp byte [cs:skLive], 0
    je short ltChain
trPoll:
    popf
%endif
%ifdef APP170I
    call dgKey
%endif
    pushf
    cmp ah, 1
    je short ltStatus
    cmp ah, 0x11
    jne short ltChain
ltStatus:
%ifdef APP170I
    push bx
    mov bx, dgVisit
    call dgCount
    pop bx
%endif
    cli
%ifdef OPT190F
    cmp word [cs:driverBusy], 0
%else
    cmp byte [cs:idleLock], 0
    jne short ltChain
    cmp byte [cs:driverBusy], 0
%endif
    jne short ltChain
    push bp
    mov bp, sp
    test byte [bp+9], 2
    pop bp
    je short ltChain
    ; Select the secondary visit through the stack switch. POPF restores CF.
    stc
    call lanVisit
%ifdef APP170D
    mov byte [cs:ldRelayed], 0
%endif
ltChain:
    popf
    jmp far [cs:ltOld]


%ifdef OPT190F
; lanVisit has saved BX on the private stack before calling ltWork.
; Count the specific reason if any, then tail-call the shared counter.
dgFailNoDos:
    mov bx, dgNoDos
    jmp short dgReason
dgFailDosBusy:
    mov bx, dgDosBusy
    jmp short dgReason
dgFailVectorBail:
dgFailVectorOut:
    mov bx, dgVector
dgReason:
    call dgCount
ltBail:
    mov bx, dgBail
    jmp near dgCount
%else
ltBail:
%ifdef APP170I
    push bx
    mov bx, dgBail
    call dgCount
    pop bx
%endif
    ret
%ifdef APP170I
dgFailNoDos:
    push bx
    mov bx, dgNoDos
    call dgCount
    pop bx
    jmp near ltBail
dgFailDosBusy:
    push bx
    mov bx, dgDosBusy
    call dgCount
    pop bx
    jmp near ltBail
dgFailVectorBail:
    push bx
    mov bx, dgVector
    call dgCount
    pop bx
    jmp near ltBail
dgFailVectorOut:
    push bx
    mov bx, dgVector
    call dgCount
    pop bx
    jmp near ltOut
%endif
%endif
ltWork:
%ifdef OPT190F
    mov bx, dgWork
    call dgCount
%ifdef COM190
    ; No packet driver in this build. Before a serial grant the
    ; keyboard visitor has no work. IRQ0 still serves the listener.
    cmp byte [skLive], 1
    jne short ltBail
    xor dx, dx
%define COM_POLL190F
%endif
%else
%ifdef APP170I
    push bx
    mov bx, dgWork
    call dgCount
    pop bx
%endif
%endif
%ifdef COM_POLL190F
%else
%ifdef APP181
    cmp byte [skLive], 1
    jne short skLanCheck
    xor dx, dx
    jmp short skDosGuard
skLanCheck:
%endif
    cmp byte [lanOwner], 2
    jne short ltBail
    cmp byte [driverBusy], 0
    jne short ltBail
    mov dl, [lanSlot]
    mov al, dl
    and al, 1
    or al, [umMode]
    jne short ltBail
%ifdef APP181
skDosGuard:
%endif
%endif
    les di, [ltDos]
    or di, di
%ifdef APP170I
%ifdef APP190
    je short dgFailNoDos
%else
    jne short dgHasDos
    jmp near dgFailNoDos
%endif
dgHasDos:
%else
    je short ltBail
%endif
    dec di
    ; AH = InDOS, AL = critical error. A DOS idle indication can
    ; account for a single DOS character read, never a nested one.
    mov ax, [es:di]
    or al, al
%ifdef APP170I
%ifdef APP190
    jne short dgFailDosBusy
%else
    je short dgNoCritical
    jmp near dgFailDosBusy
%endif
dgNoCritical:
%else
    jne short ltBail
%endif
    cmp ah, [ltDOSIdle]
%ifdef APP170I
%ifdef APP190
    ja short dgFailDosBusy
%else
    jbe short dgDosOK
    jmp near dgFailDosBusy
%endif
dgDosOK:
%else
    ja short ltBail
%endif
    xor ax, ax
    mov es, ax
%ifdef APP170D
    mov ax, [es:90]
    or ax, ax
%ifdef APP170I
%ifdef APP190
    je short dgFailVectorBail
%else
    jne short dgVectorPresent
    jmp near dgFailVectorBail
%endif
dgVectorPresent:
%else
    je short ltBail
%endif
    mov bx, cs
    cmp ax, bx
    jne short ldRelay
    cmp word [es:88], ltPoll
%ifdef APP170I
    je short dgVectorOwnerOK
    jmp near dgFailVectorBail
dgVectorOwnerOK:
%else
    jne short ltBail
%endif
    jmp short ldPacket
ldRelay:
    cmp word [ltOld+2], 0
%ifdef APP170I
    jne short dgRelayOK
    jmp near dgFailVectorBail
dgRelayOK:
%else
    je short ltBail
%endif
    inc byte [ldRelayed]
ldPacket:
%else
    cmp word [es:88], ltPoll
    jne short ltBail
    mov ax, cs
    cmp [es:90], ax
    jne short ltBail
%endif
%ifdef APP181
%ifdef COM_POLL190F
%else
    cmp byte [skLive], 1
    je short skSerialVector
%endif
%endif
%ifdef COM_POLL190F
%else
    mov al, [pktInt]
    xor ah, ah
    shl ax, 1
    shl ax, 1
    mov di, ax
    mov si, lanVector
    cmpsw
%ifdef APP170I
    je short dgVectorPartOK
    jmp near dgFailVectorOut
dgVectorPartOK:
%else
    jne short ltOut
%endif
    cmpsw
%ifdef APP170I
    je short dgVectorAllOK
    jmp near dgFailVectorOut
dgVectorAllOK:
%else
    jne short ltOut
%endif
%ifdef APP181
skSerialVector:
%endif
%endif
    push cs
    pop es
    cmp byte [wsKeyText], 0
    je short ltOut
    cmp byte [vwState], 2
    jb short ltDue
    cmp byte [vwApproved], 1
    jne short ltOut
ltDue:
    or dl, dl
    jne short ltCheckPIC
    cmp byte [tcpState], 0
    je short ltOut
    cmp byte [tcpState], 8
    je short ltCheckPIC
    cmp byte [vwStop], 0
    jne short ltCheckPIC
    mov ax, [lanTicks]
    xchg ax, [ltWhen]
    cmp ax, [lanTicks]
    je short ltOut
ltCheckPIC:
    call ltPicFree
%ifdef OPT190F
    je short dgPicClear
    mov bx, dgPicBusy
    jmp near dgReason
dgPicClear:
    mov bx, dgPass
    call dgCount
%else
%ifdef APP170I
    je short dgPicClear
    push bx
    mov bx, dgPicBusy
    call dgCount
    pop bx
    jmp near ltOut
dgPicClear:
%else
    jne short ltOut
%endif
%ifdef APP170I
    push bx
    mov bx, dgPass
    call dgCount
    pop bx
%endif
%endif
    sti
%ifdef APP181
    cmp byte [skLive], 1
    jne short skLANBound
    jmp near skVisit
skLANBound:
%ifdef APP190
%ifdef COM190
%else
    ; INT 16h may get here before IRQ0. Apply the same tie-break when
    ; both transports have data, without probing or opening a new port.
    cmp byte [trMode], 2
    jne short tmForeground
    cmp byte [skArmed], 1
    jne short tmForeground
    cmp byte [tcpState], 0
    jne short tmForeground
    mov al, [uRxHead]
    cmp al, [uRxTail]
    je short tmForeground
    call skVisit
    push cs
    pop es
tmForeground:
%endif
%endif
%endif
    jmp near ltBound
ltOut:
%ifdef OPT190F
    jmp near ltBail
%else
%ifdef APP170I
    push bx
    mov bx, dgBail
    call dgCount
    pop bx
%endif
    ret
%endif
