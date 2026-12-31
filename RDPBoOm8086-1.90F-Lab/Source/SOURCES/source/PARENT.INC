; A suspended DOS parent, never a TSR. Only /PLAY reaches this code.
; CS:0000..0399 code and parameters, 0400..2799 test area and
; 2800..3823 stack (decimal). No references to the rest of the image
; after the resize. 255 paragraphs including PSP, plus the DOS header.
playRun:
    mov sp, 3824
    mov es, [psp]
    mov bx, 255
    mov ah, 0x4a
    int 0x21
    jb short playResizeError
    push cs
    pop ds
    push cs
    pop es
    cld
    mov di, 400
    mov cx, 1200
    mov ax, 0xa55a
    rep stosw
    mov [playBlock+4], cs
    mov [playBlock+8], cs
    mov [playBlock+12], cs
    mov dx, playFile
    mov bx, playBlock
    mov ax, 0x4b00
    int 0x21
    jb short playExecError
    mov ah, 0x4d
    int 0x21
    mov dx, playAbnormal
    or ah, ah
    jne short playVerify
    mov dx, playOK
    jmp short playVerify
playExecError:
    mov dx, playLoadError
playVerify:
    push cs
    pop ds
    cld
    mov si, 400
    mov cx, 1200
playWord:
    lodsw
    cmp ax, 0xa55a
    jne short playDamaged
    loop playWord
    jmp short playClear
playDamaged:
    mov dx, playChanged
playClear:
    push cs
    pop es
    mov di, 400
    mov cx, 1200
    xor ax, ax
    rep stosw
    jmp short playResult
playResizeError:
    mov dx, playNoRoom
playResult:
    push cs
    pop ds
    push dx
    mov ah, 9
    int 0x21
    pop dx
    mov ax, 0x4c01
    cmp dx, playOK
    jne short playQuit
    mov al, 0
playQuit:
    int 0x21
playBlock:
    dw 0,playTail,0,playFCB,0,playFCB,0
playFCB:
    db 0,'           ',0,0,0,0,0,0,0,0
playTail:
    db 0,13
playFile:
    db '.\'
playName:
    times 14 db 0
playOK:
    db 13,10,'2400 bytes intact. Back to DOS.',13,10,'$'
playChanged:
    db 13,10,'RAM test failed.',13,10,'$'
playLoadError:
    db 13,10,'Cannot load game.',13,10,'$'
playNoRoom:
    db 'Resize failed.',13,10,'$'
playAbnormal:
    db 13,10,'Abnormal game exit.',13,10,'$'
