; One local transfer, one current directory, no remote paths or commands.
; The DOS keyboard selects direction. Never overwrite an existing file.
; 128 raw bytes per block. CRC-16 on both frames. Automatic retries and a length-checked progress meter.
xferMain:
    mov byte [exitCode], 1
%ifdef APP139
    call localConsole139
    jb short xfNo
%else
    xor bx, bx
    mov ax, 0x4400
    int 0x21
    jb short xfNo
    and dl, 0x81
    cmp dl, 0x81
    jne short xfNo
    mov bx, 1
    mov ax, 0x4400
    int 0x21
    jb short xfNo
    and dl, 0x82
    cmp dl, 0x82
    jne short xfNo
%endif
    call openState
    jb short xfNo
    cmp byte [cmd], 9
    je short xfHasLink
    cmp word [uart], 0
    je short xfNo
xfHasLink:
    ; Count only the bytes exchanged by this process. Keep the DOS handle
    ; open so that all local exits, including a failed retry, can save them.
    push ds
    pop es
    mov di, sentBytes
    mov cx, 8
    xor ax, ax
    rep stosb
    cmp byte [cmd], 9
    jne short xfManual
    call upMain
    jmp short xfFinish
xfManual:
    call xfTransfer
xfFinish:
    ; Save the two deltas in the now idle file buffer, then re-read the
    ; 77-byte state. Never overwrite activity recorded while DOS was idle.
    cld
    push ds
    pop es
    mov si, sentBytes
    mov di, xfData
    mov cx, 8
    rep movsb
    call uiRead
    jae short xfMerge
    jmp near stateFailed
xfMerge:
    mov si, xfData
    lodsw
    add [sentBytes], ax
    lodsw
    adc [sentBytes+2], ax
    lodsw
    add [gotBytes], ax
    lodsw
    adc [gotBytes+2], ax
    jmp near finish
xfNo:
    mov dx, xfLocal
    call say
    jmp near exitLocal
xfTransfer:
    mov ah, 15
    int 0x10
    and al, 127
    cmp al, 3
    jbe short xfMenu
    cmp al, 7
    je short xfMenu
    ; Avoid changing even one pixel before the operator chooses G.
    xor ah, ah
    int 0x16
    and al, 0xdf
    cmp al, 71
    jne short xfCancel
    jmp near xfGraphics
xfMenu:
    mov dx, xfIntro
    call say
    xor ah, ah
    int 0x16
    and al, 0xdf
    cmp al, 83
    je short xfOpen
    cmp al, 82
    je short xfNew
    cmp al, 71
    jne short xfCancel
    jmp near xfGraphics
xfCancel:
    mov byte [exitCode], 2
    mov dx, xfAbort
    jmp near say
xfOpen:
    mov dx, xfOut
    mov ax, 0x3d00
    int 0x21
    jb short xfFileFail
    mov [xfHandle], ax
    mov byte [xfType], 83
    call xfBeginOut
    jae short xfNext
    jmp near xfError
xfNew:
    mov dx, xfIn
    mov ax, 0x4300
    int 0x21
    jae short xfFileFail
    cmp ax, 2
    jne short xfFileFail
    mov dx, xfPart
    xor cx, cx
    mov ah, 0x5b
    int 0x21
    jb short xfFileFail
    mov [xfHandle], ax
    call xfBeginIn
    jae short xfNext
    mov byte [xfType], 82
    jmp near xfError
xfFileFail:
    mov dx, xfFileError
    jmp near say
xfNext:
    mov word [xfSize], 0
    cmp byte [xfType], 82
    je short xfExchange
    mov bx, [xfHandle]
    mov cx, 128
    mov dx, xfData
    mov ah, 0x3f
    int 0x21
    jb short xfError
    mov [xfSize], ax
    or ax, ax
    je short xfExchange
    cmp word [xfBlock], 8192
    jae short xfError
xfExchange:
    call xfBlockIO
    jb short xfError
    cmp byte [xfType], 82
    jne short xfStep
    mov cx, [xfReplySize]
    mov [xfSize], cx
    or cx, cx
    je short xfStep
    cmp word [xfBlock], 8192
    jae short xfError
    mov bx, [xfHandle]
    mov dx, xfData
    mov ah, 0x40
    int 0x21
    jb short xfError
    cmp ax, [xfSize]
    jne short xfError
xfStep:
    mov ax, [xfSize]
    call xfAdvance
    jb short xfError
    cmp word [xfSize], 0
    je short xfDone
    add word [xfBlock], 1
    jmp short xfNext
xfError:
    mov bx, [xfHandle]
    mov ah, 0x3e
    int 0x21
    cmp byte [xfType], 82
    jne short xfFail
    mov dx, xfPart
    mov ah, 0x41
    int 0x21
xfFail:
    mov dx, xfProblem
    jmp near say
xfDone:
    mov bx, [xfHandle]
    mov ah, 0x3e
    int 0x21
    jb short xfFail
    cmp byte [xfType], 82
    jne short xfOK
    push ds
    pop es
    mov dx, xfPart
    mov di, xfIn
    mov ah, 0x56
    int 0x21
    jb short xfFail
%ifdef APP139
    call sent139
%else
    mov byte [xfType], 68
    mov byte [readProfile], 0
    call xfBuild
    call sendFrame
%endif
xfOK:
    mov dx, xfFull
    call say
    mov byte [exitCode], 0
    mov dx, xfSuccess
    jmp near say

xfBuild:
    mov di, xfNum
    mov ax, [xfBlock]
    call hexword
    inc di
    mov cx, [xfSize]
    or cx, cx
    je short xfCheck
    mov si, xfData
    cmp byte [xfType], 71
    jne short xfEncode
    call xfRle
xfEncode:
    call hexSpan
xfCheck:
    mov si, xfHead
%ifdef APP140
    jmp near finishFrame140
%else
    call frameCRC
    mov word [di], 0x0a0d
    add di, 2
    mov [sendTo], di
    mov word [sendFrom], xfHead
    ret

%endif
; Use the idle RX array for run/value pairs only when strictly smaller.
; No extra resident memory. xfSize always describes the raw block.
xfRle:
    push di
    mov di, xfRx
xfRun:
    lodsb
    mov ah, 1
    dec cx
xfTestRun:
    or cx, cx
    je short xfRunOut
    cmp [si], al
    jne short xfRunOut
    inc si
    add ah, 1
    dec cx
    jmp short xfTestRun
xfRunOut:
    mov [di], ah
    mov [di+1], al
    add di, 2
    mov bx, di
    sub bx, xfRx
    cmp bx, [xfSize]
    jae short xfRaw
    or cx, cx
    jne short xfRun
    mov byte [xfType], 90
    mov cx, bx
    mov si, xfRx
    pop di
    ret
xfRaw:
    mov cx, [xfSize]
    mov si, xfData
    pop di
    ret

xfBlockIO:
    mov byte [readProfile], 2
    mov byte [xfTries], 12
    cmp byte [cmd], 9
    jne short xfStandardWait
    ; In /MAJ continue after bursts of bad CRCs. Keep silent-link timeouts
    ; bounded, and always poll Esc at the start of the next retry.
    cmp word [xfBlock], 0
    je short xfStandardWait
    mov byte [xfTries], 20
xfStandardWait:
    cmp byte [xfType], 90
    jne short xfNormal
    mov byte [xfType], 71
xfNormal:
    call xfBuild
xfRetry:
    mov ah, 1
    int 0x16
    jne short xfKeyboard
    jmp short xfContinue
xfKeyboard:
    xor ah, ah
    int 0x16
    cmp al, 27
    je short xfBad
xfContinue:
    mov word [xfEnd], 0
    call sendFrame
    push ds
    pop es
    cld
    call xfValidate
    jae short xfPassed
    sub byte [xfTries], 1
    jne short xfRetry
xfBad:
    stc
    ret
xfPassed:
    clc
    ret

; Same bounded BIOS receive as the local network profile dialogue.
xfReceive:
    mov di, xfRx
xfPoll:
    call biosRead
    jae short xfReadOK
    jmp near xfResync
xfReadOK:
    mov [di], al
    inc di
    cmp al, 10
    je short xfLine
    cmp di, xfRxLimit
    jb short xfPoll
xfRxEnd:
    ret
xfLine:
    mov [xfEnd], di
    ret

xfShort:
    stc
    ret
xfValidate:
    mov di, [xfEnd]
    cmp di, xfRxMin
    jb short xfShort
    sub di, 2
    cmp word [di], 0x0a0d
    jne short xfShort
    sub di, 5
    mov ax, di
    sub ax, xfPayload
    shr ax, 1
    jb short xfShort
    mov [xfReplySize], ax
    mov si, xfRx
    mov bx, di
    mov cx, 5
    mov di, xfSaved
    push si
    mov si, bx
    rep movsb
    mov di, bx
    pop si
    call frameCRC
    sub di, 5
    mov si, xfSaved
    mov cx, 5
    repe cmpsb
    jne short xfWrong
    mov si, xfRx
    cmp word [si+2], 0x3141
    jne short xfWrong
    mov byte [si+2], 70
    mov di, xfHead
    mov cx, 12
    repe cmpsb
    jne short xfWrong
    mov cx, [xfReplySize]
    or cx, cx
    je short xfValid
    cmp byte [xfType], 73
    je short xfLengthReply
    cmp byte [xfType], 82
    jne short xfWrong
xfLengthReply:
    cmp cx, 128
    ja short xfWrong
    mov di, xfData
xfUnpack:
    call fromHex
    jb short xfWrong
    add al, al
    add al, al
    add al, al
    add al, al
    mov ah, al
    call fromHex
    jb short xfWrong
    or al, ah
    stosb
    loop xfUnpack
xfValid:
    clc
    ret
xfWrong:
    stc
    ret

xfHandle:
    dw 0
xfBlock:
    dw 0
xfTries:
    db 0
xfSize:
    dw 0
xfReplySize:
    dw 0
xfEnd:
    dw 0
xfSaved:
    times 5 db 0
; The transfer arrays are in the shared foreground arena in RDPCON.ASM.
xfIn:
    db 'RDPIN.DAT',0
xfPart:
    db 'RDPIN.TMP',0
xfOut:
    db 'RDPOUT.DAT',0
%ifdef APP140
xfIntro:
    db 13,10,'Serial transfer 1 MiB max. Esc cancels.',13,10
    db 'S Send RDPOUT.DAT   R Receive RDPIN.DAT',13,10
    db 'G Send one graphics frame',13,10,'$'
xfAbort:
    db 'Transfer canceled.',13,10,'$'
xfLocal:
    db 'Use a local console and /TX.',13,10,'$'
xfFileError:
    db 'Check RDPOUT.DAT. RDPIN.DAT and RDPIN.TMP must be absent.',13,10,'$'
xfProblem:
    db 13,10,'Transfer failed. Check link and disk.',13,10,'$'
xfSuccess:
    db 'Transfer complete.',13,10,'$'
%else
xfIntro:
    db 13,10,'Serial transfer   1 MiB limit   Esc to cancel',13,10
    db 'S  Send RDPOUT.DAT     R  Receive as RDPIN.DAT',13,10
    db 'G  Send one graphics frame. Press S / R / G or Esc.',13,10,'$'
xfAbort:
    db 'Transfer canceled.',13,10,'$'
xfLocal:
    db 'A local console and a driver with /TX are required.',13,10,'$'
xfFileError:
    db 'Check RDPOUT.DAT or make sure RDPIN.DAT and RDPIN.TMP do not exist.',13,10,'$'
xfProblem:
    db 13,10,'Transfer interrupted or failed. Check the link and disk.',13,10,'$'
xfSuccess:
    db 'Transfer complete.',13,10,'$'
%endif
%include "GFX.INC"

%include "PROGRESS.INC"
