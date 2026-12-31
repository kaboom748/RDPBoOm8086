; Only the local PSP tail can name a game. One bare 8.3 filename,
; no path, shell, arguments, wildcard, redirection or PATH search.
; SI is one byte past the first character of the second token.
playParse:
    cmp dl, 5
    jne short playBad
    cmp word [arg], 0x502f
    jne short playBad
    cmp word [arg+2], 0x414c
    jne short playBad
    cmp byte [arg+4], 89
    jne short playBad
    dec si
    inc cx
    mov di, playName
    xor bx, bx
playNext:
    mov al, [es:si]
    inc si
    dec cx
    cmp al, 46
    je short playDot
    cmp al, 32
    je short playSpace
    cmp al, 9
    je short playSpace
    cmp bl, 8
    jae short playBad
    cmp al, 45
    je short playSave
    cmp al, 95
    je short playSave
    cmp al, 48
    jb short playBad
    cmp al, 57
    jbe short playSave
    and al, 0xdf
    cmp al, 65
    jb short playBad
    cmp al, 90
    ja short playBad
playSave:
    mov [di], al
    inc di
    inc bx
    jmp short playMore
playBad:
    stc
    ret
playDot:
    cmp bh, 0
    jne short playBad
    or bl, bl
    je short playBad
    mov [di], al
    inc di
    mov bx, 0x0105
    mov bp, di
playMore:
    or cx, cx
    jne short playNext
    jmp short playSuffix
playSpace:
    or cx, cx
    je short playSuffix
    mov al, [es:si]
    inc si
    dec cx
    cmp al, 32
    je short playSpace
    cmp al, 9
    je short playSpace
    jmp short playBad
playSuffix:
    cmp bx, 0x0108
    jne short playBad
    mov si, bp
    cmp word [si], 0x5845
    jne short playCom
    cmp byte [si+2], 69
    jne short playBad
    jmp short playValid
playCom:
    cmp word [si], 0x4f43
    jne short playBad
    cmp byte [si+2], 77
    jne short playBad
playValid:
    mov byte [di+1], 255
    mov byte [cmd], 17
    clc
    ret
playCheck:
    mov ax, 0x3000
    int 0x21
    cmp al, 5
    jb short playVersion
    cmp al, 7
    ja short playVersion
    jmp near demoEntry
playVersion:
    mov byte [exitCode], 1
    jmp near exitLocal

playPaint:
    mov si, playTiny
    cmp byte [dlgWidth], 19
    je short playTinyTitle
    mov si, dlgBrand
    call dlgTable
    mov si, playWide
    call dlgTable
    mov dx, 0x050d
    jmp short playShowName
playTinyTitle:
    call dlgTable
    mov dx, 0x0303
playShowName:
    mov bl, 0x1e
    mov si, playName
    call dlgLetter
    call dlgMeter
    jmp near dlgButtons
playYes:
    db 0x2f,'       Starting local game        ',0,255
playWide:
    db 1,25,0x30,'LOCAL PLAY',0
    db 3,3,0x1f,'Launch this game from DOS?',0
    db 7,3,0x1b,'Parent block',0,7,22,0x1f,'4096 bytes',0
    db 8,3,0x1b,'Test area inside',0,8,22,0x1f,'2400 bytes',0
    db 10,3,0x1f,'Local RAM test. No connection.',0
    db 11,3,0x1b,'Auto-decline',0,255
playTiny:
    db 1,2,0x30,'RDPBoOm  PLAY',0
    db 2,2,0x1f,'Launch game?',0
    db 5,1,0x1b,'4096 byte parent',0
    db 6,1,0x1f,'Local RAM test',0
    db 7,1,0x1b,'Auto-decline',0,255
