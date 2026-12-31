; Local timing commands. Both exit through savedState, without writing back
; the 77-byte block. The driver is the only owner of the timing data.
measureCommand:
    call openState
    jae short measureOpen
    jmp near unavailable
measureOpen:
    mov byte [exitCode], 1
    mov bx, [fd]
    cmp byte [cmd], 15
    jb short measureOld
    jmp near gameCommand
measureOld:
    cmp byte [cmd], 10
    jne short measureRead
    mov ax, 0x4403
    mov cx, 8
    mov dx, measureMark
    int 0x21
    jb short measureBad
    cmp ax, 8
    jne short measureBad
    mov byte [exitCode], 0
    mov dx, measureStarted
    jmp short measureMessage

; Stop the measurement before any console output on /STAT.
measureRead:
%ifdef APP140
    mov cx, 24
    call readTiming140
    jb short measureBad
    mov dx, measureInactive
    or ax, ax
    je short measureMessage
    cmp ax, 1
    je short measureReport
%else
    mov ax, 0x4402
    mov cx, 24
    mov dx, measureData
    int 0x21
    jb short measureBad
    cmp ax, 24
    jne short measureBad
    cmp word [measureData], 0x4252
    jne short measureBad
    cmp word [measureData+2], 0x3532
    jne short measureBad
    cmp word [measureData+6], 0
    jne short measureBad
    mov dx, measureInactive
    cmp word [measureData+4], 0
    je short measureMessage
    cmp word [measureData+4], 1
    je short measureReport
%endif
measureBad:
    mov dx, measureError
measureMessage:
    push dx
    mov dx, banner
    call say
    pop dx
    call say
    jmp near savedState

measureReport:
    mov byte [exitCode], 0
measureTiming:
    mov dx, banner
    call say
    mov si, measureData
    add si, 8
    mov dx, measureTicks
    call measurePrint
    mov dx, measureCalls
    call measurePrint
    mov dx, measureMaxGap
    call measurePrint
    mov dx, measureLastGap
    call measurePrint
    mov ax, [measureData+8]
    or ax, [measureData+10]
    jne short measureCheckCalls
    mov dx, measureNoTicks
    call say
measureCheckCalls:
    mov ax, [measureData+12]
    or ax, [measureData+14]
    jne short measureDone
    mov dx, measureNoCalls
    call say
measureDone:
    jmp near savedState

; Print label DS:DX and unsigned dword DS:SI to DOS stdout. Divide the
; high word first, then divide the remainder and the low word by ten.
; The second dividend is always less than 10 * 65536.
measurePrint:
    push si
    call say
    pop si
    mov bx, [si]
    mov cx, [si+2]
    add si, 4
    push si
    mov si, 10
    mov di, measureEnd
%ifdef APP140
    call decimal140
%else
measureDigit:
    mov ax, cx
    xor dx, dx
    div si
    mov cx, ax
    mov ax, bx
    div si
    mov bx, ax
    add dl, 48
    dec di
    mov [di], dl
    or ax, cx
    jne short measureDigit
%endif
    mov dx, di
    call say
    pop si
    ret
%ifdef APP140
%else
measureMark:
    db 'RB25MARK'
%endif
%ifdef APP139
%else
measureData:
    times 42 db 0
measureDigits:
    times 10 db 0
measureEnd:
    db 13,10,'$'
%endif
%ifdef APP140
measureStarted:
    db 'Run RDPCON /STAT after play.',13,10,'$'
measureInactive:
    db 'Start with RDPCON /MARK.',13,10,'$'
measureError:
    db 'No timing. Check LAN driver.',13,10,'$'
measureTicks:
    db 'INT 1Ch ticks    = $'
measureCalls:
    db 'LAN via INT 28h  = $'
measureMaxGap:
    db 'Max gap (ticks)  = $'
measureLastGap:
    db 'Last gap (ticks) = $'
measureNoTicks:
    db 'No ticks. Time unknown.',13,10,'$'
measureNoCalls:
    db 'No LAN calls via INT 28h.',13,10,'$'
%else
measureStarted:
    db 'Run RDPCON /STAT after the game.',13,10,'$'
measureInactive:
    db 'No active test. Use RDPCON /MARK.',13,10,'$'
measureError:
    db 'Timing unavailable. Check the LAN driver.',13,10,'$'
measureTicks:
    db 'INT 1Ch ticks          = $'
measureCalls:
    db 'LAN calls via INT 28h  = $'
measureMaxGap:
    db 'Longest gap (ticks)    = $'
measureLastGap:
    db 'Final gap (ticks)      = $'
measureNoTicks:
    db 'No ticks observed. Elapsed time is unknown.',13,10,'$'
measureNoCalls:
    db 'No LAN calls via INT 28h during this test.',13,10,'$'
%endif
