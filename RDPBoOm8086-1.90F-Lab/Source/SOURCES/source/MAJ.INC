; RDPCON /UPDATE or /MAJ. One foreground owner-signed product update.
; DOS file names are constants, relative only to the current drive root.
; No process launch, driver load, reset or change to the boot files.
upMain:
    mov ax, appEnd
    add ax, 1040
    mov [upBuf], ax
    add ax, 33295
    jb short upNoSpace
    mov cl, 4
    shr ax, cl
    add ax, 16
    mov bx, ax
    mov es, [psp]
    mov ah, 0x4a
    int 0x21
    push ds
    pop es
    jae short upReady
upNoSpace:
    mov dx, upNoRam
    jmp near say
upReady:
    mov dx, upIntro
    call say
    call upLAN
    cmp al, 2
    je short upExit
    cmp al, 1
    jne short upBySerial
    mov word [upSource], upFromLAN
    jmp near upReceived
upExit:
    ret
upBySerial:
    cmp word [uart], 0
    jne short upShowSerial
    mov dx, ulNone
    jmp near say
upShowSerial:
    mov dx, ulSerial
    call say
    call xfBeginIn
    jb short upXferError
    cmp word [xfLength+2], 0
    jne short upXferError
    cmp word [xfLength], 33072
    ja short upXferError
upLoop:
    call xfBlockIO
    jb short upXferError
    mov ax, [xfReplySize]
    call xfAdvance
    jb short upXferError
    mov cx, [xfReplySize]
    or cx, cx
    je short upEnd
    mov ax, [upTotal]
    mov di, ax
    add ax, cx
    cmp ax, 33072
    ja short upXferError
    mov [upTotal], ax
    add di, [upBuf]
    mov si, xfData
    cld
    rep movsb
    add word [xfBlock], 1
    jmp short upLoop
upXferError:
    mov dx, xfProblem
    jmp near say
upEnd:
    ; D means all bytes received. Only the DOS console confirms installation.
%ifdef APP139
    call sent139
%else
    mov byte [xfType], 68
    mov byte [readProfile], 0
    call xfBuild
    call sendFrame
%endif
upReceived:
    mov dx, xfFull
    call say
    mov dx, upChecking
    call say
    push ds
    pop es
    cld
    call upValidate
    jae short upValid
    mov dx, upReject
    jmp near say
upValid:
    mov dx, upStageInfo
    call say
    call upStage
    jae short upVerified
    jmp near say
upVerified:
    call upConfirm
    jae short upInstall
    mov byte [exitCode], 2
    mov dx, upCancel
    jmp near upClean
upInstall:
    push ds
    pop es
    mov dx, [upPath]
    mov di, upBackup
    mov ah, 0x56
    int 0x21
    jb short upRenameError
    mov dx, [upTemp]
    mov di, [upPath]
    mov ah, 0x56
    int 0x21
    jae short upSuccess
    mov dx, upBackup
    mov di, [upPath]
    mov ah, 0x56
    int 0x21
    jae short upRenameError
    mov dx, upRecover
    jmp near say
upRenameError:
    mov dx, upFileErr
    jmp near upClean
upSuccess:
    mov byte [exitCode], 0
    mov dx, upOK
    cmp word [upPath], upExe
    je short upPrint
    mov dx, upNextBoot
upPrint:
    ; Print the receipt only after both DOS renames have succeeded.
    ; Reading the old EXE has already reused the transfer buffer.
    call say
    mov dx, [upSource]
    call say
    call upPrintVersion
    mov dx, upSeparator
    call say
    mov ax, [upSize]
    call sayDec
    mov dx, upOctets
    jmp near say

; Unsigned release number stored in hundredths. Keep both minor digits.
upPrintVersion:
    mov ax, [upVersion]
    xor dx, dx
    mov cx, 100
    div cx
    push dx
    call sayDec
    mov al, 46
    call charBIOS
    pop ax
    cmp ax, 10
    jae short upFraction
    push ax
    mov al, 48
    call charBIOS
    pop ax
upFraction:
    jmp near sayDec

; Signed bytes are the entire 48-byte header followed by exactly one image.
upValidate:
    mov ax, [upTotal]
    cmp ax, 1328
    jb short upInvalid
    sub ax, 304
    mov bx, [upBuf]
    mov si, bx
    mov di, upMagic
    mov cx, 8
    repe cmpsb
    jne short upInvalid
    cmp [bx+12], ax
    jne short upInvalid
    mov [upSize], ax
    cmp word [bx+14], 0x3131
    jne short upInvalid
    mov ax, [bx+8]
%ifdef APP135
%ifdef APP136
%ifdef APP138
%ifdef APP139
%ifdef APP140
    cmp ax, 140
%else
    cmp ax, 139
%endif
%else
    cmp ax, 138
%endif
%else
    cmp ax, 136
%endif
%else
    cmp ax, 135
%endif
%else
%ifdef APP134
    cmp ax, 134
%else
%ifdef APP133
    cmp ax, 133
%else
    cmp ax, 132
%endif
%endif
%endif
    jbe short upInvalid
    mov [upVersion], ax
    mov di, upBackNo
    call hexword
    mov bx, [upBuf]
    mov si, bx
    add si, 48
    mov [upImage], si
    cmp word [bx+10], 2
    je short upDriver
    cmp word [bx+10], 1
    jne short upInvalid
    cmp word [si], 0x5a4d
    jne short upInvalid
    mov ax, [bx+8]
    cmp ax, [si+40]
    jne short upInvalid
    call upCheckNE
    jb short upInvalid
    add si, 32
    mov di, upMarker
    mov cx, 8
    repe cmpsb
    je short upSigned
upInvalid:
    stc
    ret
upDriver:
%ifdef APP134
    cmp word [upSize], 32768
%else
%ifdef APP133
    ; The existing EXE transport already accepts a 32 KiB load image.
    ; Keep its allocation, verification and staging checks unchanged.
    cmp word [upSize], 24576
%else
    cmp word [upSize], 16384
%endif
%endif
    ja short upInvalid
    cmp word [si], 65535
    jne short upInvalid
    cmp word [si+2], 65535
    jne short upInvalid
    cmp word [si+4], 0xc800
    jne short upInvalid
    add si, 10
    mov di, upName
    mov cx, 8
    repe cmpsb
    jne short upInvalid
    mov word [upPath], upSys
    mov word [upTemp], upSysNew
    mov byte [upBackup+3], 83
upSigned:
    mov si, [upBuf]
    add si, 16
    mov di, upBaseHash
    mov cx, 32
    rep movsb
    add si, [upSize]
    mov di, rsaSignature
    mov cx, 256
    rep movsb
    mov si, [upBuf]
    mov cx, [upTotal]
    sub cx, 256
    call sha256
    call verifySignature
    ret

; Check the MZ load image and embedded Win16 header before accepting EXE.
upCheckNE:
    cmp word [si+62], 0
    jne short upBadNE
    mov di, [si+60]
    mov ax, [upSize]
    sub ax, 64
    cmp di, ax
    ja short upBadNE
    mov ax, [si+4]
    or ax, ax
    je short upBadNE
    cmp ax, 64
    ja short upBadNE
    mov dx, [si+2]
    cmp dx, 511
    ja short upBadNE
    or dx, dx
    je short upPages
    dec ax
upPages:
    mov cl, 9
    shl ax, cl
    add ax, dx
    cmp ax, di
    ja short upBadNE
    mov cl, 4
    shr ax, cl
    cmp word [si+8], 4
    jb short upBadNE
    cmp [si+8], ax
    ja short upBadNE
    add di, si
    cmp word [di], 0x454e
    jne short upBadNE
    clc
    ret
upBadNE:
    stc
    ret

; Stage exclusively. Close and reopen to catch short writes and compare
; all bytes by digest. No untrusted image is written before verification.
upStage:
    mov dx, upBackup
    mov ax, 0x4300
    int 0x21
    jae short upBusy
    cmp ax, 2
    jne short upBusy
    mov si, [upImage]
    mov cx, [upSize]
    call sha256
    mov si, digestBytes
    mov di, upNewHash
    mov cx, 32
    rep movsb
    mov si, digestBytes
    mov di, upBaseHash
    mov cx, 32
    repe cmpsb
    je short upSame
    mov dx, [upTemp]
    xor cx, cx
    mov ah, 0x5b
    int 0x21
    jb short upBusy
    mov bx, ax
    mov dx, [upImage]
    mov cx, [upSize]
    mov ah, 0x40
    call upIO
    jb short upWriteError
    cmp ax, [upSize]
    jne short upWriteError
    mov dx, [upTemp]
    call upRead
    jb short upWriteError
    cmp ax, [upSize]
    jne short upWriteError
    mov di, upNewHash
    call upCompare
    jne short upWriteError
    mov dx, [upPath]
    call upRead
    jb short upWrong
    mov di, upBaseHash
    call upCompare
    jne short upWrong
    clc
    ret
upSame:
    mov dx, upMismatch
    stc
    ret
upBusy:
    mov dx, upExists
    stc
    ret
upWrong:
    mov dx, upMismatch
    jmp short upDiscard
upWriteError:
    mov dx, upFileErr
upDiscard:
    call upDelete
    stc
    ret
upClean:
    call upDelete
    jmp near say
upDelete:
    push dx
    mov dx, [upTemp]
    mov ah, 0x41
    int 0x21
    pop dx
    jae short upRemoved
    push dx
    mov dx, upOrphan
    call say
    pop dx
upRemoved:
    ret

upRead:
    mov ax, 0x3d00
    int 0x21
    jb short upIOFail
    mov bx, ax
    mov cx, 32769
    mov dx, [upBuf]
    mov ah, 0x3f
upIO:
    int 0x21
    pushf
    push ax
    mov ah, 0x3e
    int 0x21
    jb short upCloseFail
    pop ax
    popf
    jb short upIOFail
    cmp ax, 32768
    ja short upIOFail
    clc
    ret
upCloseFail:
    pop ax
    popf
upIOFail:
    stc
    ret
upCompare:
    push di
    mov cx, ax
    mov si, [upBuf]
    call sha256
    pop di
    mov si, digestBytes
    mov cx, 32
    repe cmpsb
    ret

upConfirm:
    mov dx, upVerifiedText
    call say
    call upPrintVersion
    mov dx, upTargetText
    call say
    mov dx, upExeText
    cmp word [upPath], upExe
    je short upShow
    mov dx, upSysText
upShow:
    call say
    mov si, upBackup
upLetter:
    lodsb
    or al, al
    je short upPrompt
    mov dl, al
    mov ah, 2
    int 0x21
    jmp short upLetter
upPrompt:
    mov dx, upAsk
    call say
    call dosClock
    mov [startTick], ax
    mov bx, 100
upWait:
    mov ah, 1
    int 0x16
    jne short upKey
    call dosElapsed
    cmp ax, 1000
    jae short upAccept
    cmp ax, bx
    jb short upWait
    ; Repaint on each second boundary only. DOS time may skip a boundary
    ; if the computer is busy. Compute the digit from elapsed time.
    mov cl, 100
    div cl
    mov dl, 58
    sub dl, al
    mov [upSeconds], dl
    inc ax
    mul cl
    mov bx, ax
    mov dx, upCountdown
    call say
    jmp short upWait
upKey:
    xor ah, ah
    int 0x16
    cmp al, 13
    je short upAccept
    stc
    ret
upAccept:
    clc
    ret

upSource:
    dw upFromSerial
upVersion:
    dw 0
upTotal:
    dw 0
upSize:
    dw 0
upBuf:
    dw 0
upImage:
    dw 0
upPath:
    dw upExe
upTemp:
    dw upExeNew
upMagic:
    db 'RBUPD120'
upMarker:
    db 'RBCON120'
upName:
    db 'RDPINFO '
upExe:
    db '\RDPCON.EXE',0
upExeNew:
    db '\RDPCON.NEW',0
upSys:
    db '\RDPBOOM.SYS',0
upSysNew:
    db '\RDPBOOM.NEW',0
upBackup:
    db '\RBE'
upBackNo:
    db '0000.BAK',0
upIntro:
%ifdef APP135
%ifdef APP136
%ifdef APP138
%ifdef APP139
%ifdef APP140
    db 'RDPBoOm 1.40 LAB   Local update on current drive',13,10
%else
    db 'RDPBoOm 1.39 LAB   Local update on current drive',13,10
%endif
%else
    db 'RDPBoOm 1.38 LAB   Local update on current drive',13,10
%endif
%else
    db 'RDPBoOm 1.36 LAB   Local update on current drive',13,10
%endif
%else
    db 'RDPBoOm 1.35 LAB   Local update on current drive',13,10
%endif
%else
%ifdef APP134
    db 'RDPBoOm 1.34 LAB   Local update on current drive',13,10
%else
%ifdef APP133
    db 'RDPBoOm 1.33 LAB   Local update on current drive',13,10
%else
    db 'RDPBoOm 1.32 LAB   Local update on current drive',13,10
%endif
%endif
%endif
%ifdef APP140
    db 'LAN then serial. Esc cancels.',13,10
    db 'Auto-install 10 s after verification.',13,10,'$'
upNoRam:
    db 'Not enough DOS RAM.',13,10,'$'
upChecking:
    db 'Checking signature...',13,10,'$'
upStageInfo:
    db 'Signature OK. Checking staged and installed files...',13,10,'$'
upReject:
    db 13,10,'Update rejected. Check version and signature.',13,10,'$'
upExists:
    db 'Create failed. Check free space and .NEW or .BAK.',13,10,'$'
upFileErr:
    db 13,10,'Disk error. Original kept. Check .NEW.',13,10,'$'
upOrphan:
    db 13,10,'Warning. .NEW still on disk.',13,10,'$'
upMismatch:
    db 'Update rejected. Wrong base or same file.',13,10,'$'
%else
    db 'LAN first with serial fallback. Press Esc to cancel.',13,10
    db 'Installation starts automatically 10 seconds after verification.',13,10,'$'
upNoRam:
    db 'Not enough DOS memory for the update.',13,10,'$'
upChecking:
    db 'Package received. Verifying signature...',13,10,'$'
upStageInfo:
    db 'Signature valid. Checking the staged copy and the installed version...',13,10,'$'
upReject:
    db 13,10,'Update rejected. Check the package version and signature.',13,10,'$'
upExists:
    db 'Cannot create file. Check disk space and existing .NEW or .BAK files.',13,10,'$'
upFileErr:
    db 13,10,'Disk error. Original kept. Check for a leftover .NEW file.',13,10,'$'
upOrphan:
    db 13,10,'Warning. The .NEW file is still on disk.',13,10,'$'
upMismatch:
    db 'Update rejected. Wrong base version or identical file.',13,10,'$'
%endif
upVerifiedText:
    db 'Signature and files verified. Version ',36
upTargetText:
    db 13,10,'Target ',36
upFromLAN:
    db 'Installed over LAN - version ',36
upFromSerial:
    db 'Installed over serial - version ',36
upSeparator:
    db ' - ',36
upOctets:
    db ' bytes.',13,10,36
upExeText:
    db '\RDPCON.EXE. Backup ',36
upSysText:
    db '\RDPBOOM.SYS. Backup ',36
upAsk:
    db 13,10,'Esc cancels. Enter installs now.',13,10
    db 'Installing in 10 s.',36
upCountdown:
    db 13,'Installing in  '
upSeconds:
    db '9 s.',36
%ifdef APP140
upCancel:
    db 13,10,'Canceled. Original kept.',13,10,'$'
upRecover:
    db 13,10,'Do not restart. Restore the .BAK shown above.',13,10,'$'
upOK:
    db 13,10,'RDPCON.EXE updated. Run again to use it.',13,10,'$'
upNextBoot:
    db 13,10,'RDPBOOM.SYS updated on disk. Reboot to load it.',13,10,'$'
%else
upCancel:
    db 13,10,'Canceled. Original kept.',13,10,'$'
upRecover:
    db 13,10,'ERROR. Do not restart. Restore the .BAK file shown above.',13,10,'$'
upOK:
    db 13,10,'RDPCON.EXE updated. The new version runs on the next launch.',13,10,'$'
upNextBoot:
    db 13,10,'RDPBOOM.SYS updated on disk. The new driver loads at the next boot.',13,10,'$'
%endif
%ifdef APP139
%else
upBaseHash:
    times 32 db 0
upNewHash:
    times 32 db 0
%endif
; rsaSignature reuses xfRxMin once the transport has closed.
%include "TRUST.INC"
%include "DIGEST.INC"
%include "VERIFY.INC"

%include "UPLAN.INC"
