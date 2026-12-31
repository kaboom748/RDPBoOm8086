; One local text screen export. No hook, timer or receive path.
; The user at the DOS console must select /TEXT and confirm at the
; keyboard. The temporary text page is wiped on both exit paths.
textOnce:
    mov byte [exitCode], 1
    cmp byte [enableLog], 1
    jne short textDisabled
    cmp word [uart], 0
    je short textDisabled
%ifdef APP139
    call localConsole139
    jb short textDisabled
%else
    xor bx, bx
    mov ax, 0x4400
    int 0x21
    jb short textDisabled
    and dl, 0x81
    cmp dl, 0x81
    jne short textDisabled
    mov bx, 1
    mov ax, 0x4400
    int 0x21
    jb short textDisabled
    and dl, 0x82
    cmp dl, 0x82
    jne short textDisabled
%endif
    call textMode
    jb short textWrong
    ; (columns + CR/LF) * rows fits 16 bits for all byte geometries.
    ; Divide after subtracting one to avoid rounding over 64 KiB.
    xor ax, ax
    mov al, [textCols]
    add ax, 2
    xor bx, bx
    mov bl, [textRows]
    mul bx
    dec ax
    mov cl, 4
    shr ax, cl
    inc ax
    mov bx, ax
    mov ah, 0x48
    int 0x21
    jb short textRam
    mov [textSegment], ax
    mov es, ax
    call textCopy
    mov dx, textAsk
    call say
    xor ax, ax
    int 0x16
    and al, 0xdf
    cmp al, 89
    je short textSend
    mov dx, textCancelled
    mov byte [exitCode], 2
    jmp short textFree
textDisabled:
    mov dx, textNeed
    jmp near say
textWrong:
    mov dx, textNotSupported
    jmp near say
textRam:
    mov dx, textNoMemory
    jmp near say
textSend:
    mov bx, [fd]
    mov cx, [textCount]
    xor dx, dx
    push ds
    mov ds, [textSegment]
    mov ah, 0x40
    int 0x21
    pop ds
    mov dx, textIO
    jb short textFree
    cmp ax, [textCount]
    jne short textFree
    mov byte [exitCode], 0
    mov dx, textDone
textFree:
    push dx
    mov es, [textSegment]
    xor di, di
    xor ax, ax
    mov cx, [textCount]
    cld
    rep stosb
    mov ah, 0x49
    int 0x21
    pop dx
    jmp near say

%include "GEOMETRY.INC"
%ifdef APP139
; BIOS can use the dead PSP parser after dispatch. It clears all
; 256 bytes on each mode query. The /PLAY parent remains untouched.
vbeInfo equ parseTail
%else
vbeInfo:
    times 256 db 0

%endif
textCopy:
    ; INT 10h/08 reads only the cell under the cursor. Save its
    ; position, traverse the active page and restore before asking.
    mov bh, [textPage]
    mov ah, 3
    int 0x10
    push dx
    call textLinear
    push ds
    mov ax, [textVideo]
    or ax, ax
    je short textBegin
    mov ds, ax
textBegin:
    cld
    xor si, si
    xor di, di
    xor dx, dx
textLine:
    xor dl, dl
textCell:
    cmp word [cs:textVideo], 0
    je short textSlow
    lodsw
    jmp short textCheck
textSlow:
    call textRead
textCheck:
    cmp al, 32
    jb short textSpace
    cmp al, 127
    je short textSpace
    ; Do not export text hidden by an invisible attribute.
    push ax
    mov al, ah
    and al, 15
    and ah, 112
    shr ah, 1
    shr ah, 1
    shr ah, 1
    shr ah, 1
    cmp al, ah
    pop ax
    jne short textVisible
textSpace:
    mov al, 32
textVisible:
    stosb
    add dl, 1
    cmp dl, [cs:textCols]
    jb short textCell
    mov al, 13
    stosb
    mov al, 10
    stosb
    add dh, 1
    cmp dh, [cs:textRows]
    jb short textLine
    pop ds
    mov [textCount], di
    pop dx
    mov bh, [textPage]
    mov ah, 2
    int 0x10
    ret
; Establish the mapped page from BIOS mode/width/page only. Extended
; heights may use vendor-specific page strides and stay on the BIOS.
; Sample both ends of every row (character + attribute) before copying.
textLinear:
    mov word [textVideo], 0
    cmp word [textVbe], 0
    jne short textUseBIOS
    cmp byte [textPage], 0
    jne short textUseBIOS
    mov al, [serialMode]
    and al, 128
    jne short textUseBIOS
    cmp byte [textRows], 25
    jne short textUseBIOS
    mov ax, 0xb800
    cmp byte [textNumber], 1
    ja short textWide
    cmp byte [textCols], 40
    jne short textUseBIOS
    jmp short textMap
textWide:
    cmp byte [textCols], 80
    jne short textUseBIOS
    cmp byte [textNumber], 7
    jne short textMap
    mov ax, 0xb000
textMap:
    push es
    mov es, ax
    xor di, di
    xor dx, dx
textProbe:
    xor dl, dl
    call textRead
    cmp ax, [es:di]
    jne short textMismatch
    mov dl, [textCols]
    sub dl, 1
    xor ax, ax
    mov al, dl
    add di, ax
    add di, ax
    call textRead
    cmp ax, [es:di]
    jne short textMismatch
    add di, 2
    add dh, 1
    cmp dh, 25
    jb short textProbe
    mov [textVideo], es
textMismatch:
    pop es
textUseBIOS:
    ret

textRead:
    push dx
    push di
    push es
    mov bh, [textPage]
    mov ah, 2
    int 0x10
    mov bh, [textPage]
    mov ah, 8
    int 0x10
    pop es
    pop di
    pop dx
    cld
    ret
textVideo:
    dw 0
textNumber:
    db 0
textPage:
    db 0
textCols:
    db 0
textRows:
    db 0
textCount:
    dw 0
textSegment:
    dw 0
%ifdef APP140
textNeed:
    db 'Use a local console with /TX /LOG.',13,10,'$'
textNotSupported:
    db 'Use a BIOS text mode.',13,10,'$'
textNoMemory:
    db 'Not enough RAM for text.',13,10,'$'
textAsk:
    db 13,10,'Send visible text over serial?',13,10
    db 'Y sends. Other keys cancel.',13,10,'$'
textCancelled:
    db 'No text sent.',13,10,'$'
textDone:
    db 'Sent to RDPINFO. Check remote Console.',13,10,'$'
textIO:
    db 'RDPINFO write failed.',13,10,'$'
%else
textNeed:
    db 'Use a local console and enable /TX /LOG on the serial port.',13,10,'$'
textNotSupported:
    db 'Select a supported BIOS text mode.',13,10,'$'
textNoMemory:
    db 'Not enough memory to copy the screen.',13,10,'$'
textAsk:
    db 13,10,'Send the visible screen text to the PC on the serial link?',13,10
    db 'Press Y to send. Any other key cancels.',13,10,'$'
textCancelled:
    db 'Canceled. No text sent.',13,10,'$'
textDone:
    db 'Text sent to RDPINFO. Check Console on the receiving PC.',13,10,'$'
textIO:
    db 'Could not write to RDPINFO.',13,10,'$'
%endif
