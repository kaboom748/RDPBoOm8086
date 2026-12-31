; /GMON and /GEND are foreground calls. DOS unloads the EXE after each.
; Only the LAN driver's existing idle path runs between the two commands.
gameCommand:
    cmp byte [cmd], 16
    je short gameStop
    call gameSurvey
    jb short gameNoMap
    mov [gameParams+4], dx
    mov [gameParams+6], di
    mov ax, [ramHead]
    mov [gameParams], ax
    mov ax, [ramTop]
    mov [gameParams+2], ax
    mov bx, [fd]
    mov dx, gameMark
    mov cx, 16
    mov ax, 0x4403
    int 0x21
    jb short gameUnavailable
    cmp ax, 16
    jne short gameUnavailable
    mov byte [exitCode], 0
    mov dx, gameOn
    jmp near measureMessage
gameNoMap:
    mov dx, ramUnavailable
    jmp near measureMessage
gameUnavailable:
    mov dx, gameOff
    jmp near measureMessage

; Stop before the end survey and all diagnostic output. A different
; arena origin or ceiling invalidates the comparison.
gameStop:
%ifdef APP140
    mov cx, 42
    call readTiming140
    jb short gameUnavailable
    cmp ax, 1
    jne short gameUnavailable
%else
    mov ax, 0x4402
    mov cx, 42
    mov dx, measureData
    int 0x21
    jb short gameUnavailable
    cmp ax, 42
    jne short gameUnavailable
    cmp word [measureData], 0x4252
    jne short gameUnavailable
    cmp word [measureData+2], 0x3532
    jne short gameUnavailable
    cmp word [measureData+4], 1
    jne short gameUnavailable
    cmp word [measureData+6], 0
    jne short gameUnavailable
%endif
    mov ax, [measureData+24]
    mov [ramOrigin], ax
    mov ax, [measureData+26]
    mov [ramCeiling], ax
    call gameSurvey
    jb short gameNoMap
    mov [ramC], dx
    mov [ramC+2], di
    mov dx, gameTitle
    call say
    mov si, measureData
    add si, 28
    mov dx, ramStartLabel
    call ramRow
    cmp word [measureData+34], 0
    je short gameNoLow
    mov si, measureData
    add si, 36
    mov dx, gameLowLabel
    call ramRow
    jmp short gamePrintEnd
gameNoLow:
    mov dx, gameEmpty
    call say
gamePrintEnd:
    mov si, ramC
    mov dx, ramEndLabel
    call ramRow
    mov ax, [measureData+34]
    mov [ramA], ax
    mov word [ramA+2], 0
    mov si, ramA
    mov dx, gameSamples
    call measurePrint
    mov dx, gameChanged
    mov ax, [ramC]
    cmp ax, [measureData+28]
    jne short gameResult
    mov ax, [ramC+2]
    cmp ax, [measureData+30]
    jne short gameResult
    mov dx, gameSame
    mov byte [exitCode], 0
gameResult:
    call say
    mov dx, gameIncomplete
    cmp word [measureData+40], 0
    jne short gameUncertain
    mov dx, gameNoIdle
    cmp word [measureData+34], 0
    je short gameUncertain
    mov dx, gameInterval
    call say
    jmp near measureTiming
gameUncertain:
    mov byte [exitCode], 1
    call say
    jmp near measureTiming

gameSurvey:
    mov ax, 0x3000
    int 0x21
    cmp al, 5
    jb short gameVersion
    cmp al, 7
    ja short gameVersion
    jmp near ramSurvey
gameVersion:
    stc
    ret
%ifdef APP140
measureMark:
%endif
gameMark:
    db 'RB25MARK'
gameParams:
    dw 0,0,0,0
gameTitle:
    db 13,10,'DOS RAM in bytes',13,10
    db 'RDPCON loaded at Start and End.',13,10
    db '        Free    Max',13,10,'$'
gameLowLabel:
    db 'Low  $'
gameEmpty:
    db 'Low       --     --',13,10,'$'
%ifdef APP140
gameSamples:
    db 'Samples          = $'
gameSame:
    db 'Start = End.',13,10,'$'
gameChanged:
    db 'Start != End. Check MEM.',13,10,'$'
gameIncomplete:
    db 'Invalid RAM map. Incomplete.',13,10,'$'
gameInterval:
    db 'Low = sampled minima.',13,10
    db 'Samples can include DOS',13,10
    db 'or miss the game.',13,10,'$'
gameNoIdle:
    db 'No RAM samples. Incomplete.',13,10,'$'
gameOn:
    db 'RAM test on. Play',44,13,10
    db 'then RDPCON /GEND.',13,10,'$'
gameOff:
    db 'Check the LAN driver.',13,10
    db 'Use /GMON before /GEND.',13,10,'$'
%else
gameSamples:
    db 'Samples                = $'
gameSame:
    db 'Start = End.',13,10,'$'
gameChanged:
    db 'Start and End differ. Check MEM.',13,10,'$'
gameIncomplete:
    db 'Invalid RAM map. Check incomplete.',13,10,'$'
gameInterval:
    db 'Low shows the two observed minima.',13,10
    db 'Idle samples may include the prompt',13,10
    db 'or miss the game.',13,10,'$'
gameNoIdle:
    db 'No RAM samples. Check incomplete.',13,10,'$'
gameOn:
    db 'RAM test started. Run the game',44,13,10
    db 'then RDPCON /GEND.',13,10,'$'
gameOff:
    db 'Check the 1.33 LAB LAN driver.',13,10
    db 'Use /GMON before /GEND.',13,10,'$'
%endif
