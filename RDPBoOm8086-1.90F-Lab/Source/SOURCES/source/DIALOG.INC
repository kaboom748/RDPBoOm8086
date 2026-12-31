; Local text-mode preview. It has no driver handle or remote input source.
; 0 F10, 2 Esc, 3 timeout, 1 unusable console, display change or other error.
demoEntry:
    mov byte [exitCode], 1
%ifdef APP139
    call consoleText139
    jb short dlgRefuse
%else
    xor bx, bx
    mov ax, 0x4400
    int 0x21
    jb short dlgRefuse
    and dl, 0x81
    cmp dl, 0x81
    jne short dlgRefuse
    mov bx, 1
    mov ax, 0x4400
    int 0x21
    jb short dlgRefuse
    and dl, 0x82
    cmp dl, 0x82
    jne short dlgRefuse
    call textMode
    jb short dlgRefuse
%endif
    mov al, [textNumber]
    mov [dlgMode], al
    mov ax, [textVbe]
    mov [dlgVbe], ax
    mov al, [textMono]
    mov [dlgMono], al
    cmp byte [textRows], 19
    jb short dlgTight
    cmp byte [textCols], 39
    jb short dlgTight
    cmp byte [cmd], 17
    je short dlgMedium
    cmp byte [textCols], 63
    jae short dlgSetup
dlgMedium:
    mov byte [dlgWidth], 38
    jmp short dlgSetup
dlgTight:
    mov byte [dlgWidth], 19
    mov byte [dlgHeight], 11
    jmp short dlgSetup
dlgRefuse:
    jmp near exitLocal

dlgSetup:
    mov al, [textPage]
    mov [dlgPage], al
    mov al, [textCols]
    mov [dlgCols], al
    sub al, [dlgWidth]
    shr al, 1
    mov [dlgLeft], al
    mov al, [textRows]
    mov [dlgRows], al
    sub al, [dlgHeight]
    shr al, 1
    mov [dlgTop], al
    cmp byte [cmd], 14
    je short dlgDynamic
    ; /DEMO, /LAB and /PLAY share the EXE's existing save area.
    mov ax, cs
    add ax, 25
    jmp short dlgAllocated
dlgDynamic:
    ; /RAM explicitly exercises DOS allocation, ownership and release.
    call ramBefore
    jb short dlgRefuse
    ; At most 63 columns x 19 rows including the shadow, two bytes per cell.
    mov bx, 150
    mov ah, 0x48
    int 0x21
    jae short dlgAllocated
    jmp near ramNoSpace
dlgAllocated:
    mov [dlgSeg], ax
    mov bh, [dlgPage]
    mov ah, 3
    int 0x10
    mov [dlgCursor], dx
    mov [dlgShape], cx
    mov ch, 32
    mov ah, 1
    int 0x10
    call dlgCells
    call dlgPaint
    ; Flush queued events only after the demo appears. Bound the drain.
    mov cx, 32
dlgDrop:
    mov ah, 1
    int 0x16
    je short dlgReady
    xor ah, ah
    int 0x16
    loop dlgDrop
    jmp near dlgCancel
dlgReady:
    call dlgSame
    jb short dlgBadStart
    call dosClock
    mov [startTick], ax
    mov word [toneSeq], toneRequest
    mov dx, 0x61
    in al, dx
    and al, 3
    mov [toneBusy], al
    jmp short dlgLoop
dlgBadStart:
    jmp near dlgCancel
dlgLoop:
    ; Give the original resident LAN service a chance to run while waiting.
    int 0x28
    cld
    call dlgSame
    jb short dlgBadStart
    call dlgTime
    jb short dlgBadStart
    cmp ax, 3000
    jb short dlgTickOK
    jmp near dlgTimeout
dlgTickOK:
    call toneStep
    cmp byte [dlgArmed], 0
    jne short dlgTimeBar
    mov ax, [dlgElapsed]
    cmp ax, [dlgUnlock]
    jb short dlgTimeBar
    mov byte [dlgArmed], 1
    call dlgButtons
dlgTimeBar:
    mov ax, [dlgElapsed]
    mov bl, 100
    div bl
    mov ah, 30
    sub ah, al
    cmp ah, [dlgSeconds]
    je short dlgInput
    mov [dlgSeconds], ah
    call dlgMeter
dlgInput:
    mov ah, 1
    int 0x16
    je short dlgLoop
    xor ah, ah
    int 0x16
    cmp al, 27
    je short dlgEsc
    cmp ax, 0x4400
    jne short dlgLoop
    cmp byte [dlgArmed], 1
    je short dlgF10
    ; A held F10 during the initial quiet period postpones approval.
    mov ax, [dlgElapsed]
    add ax, 120
    mov [dlgUnlock], ax
    jmp short dlgLoop
dlgF10:
    call dlgSame
    jb short dlgCancel
    call dlgTime
    jb short dlgCancel
    cmp ax, 3000
    jae short dlgTimeout
    cmp byte [cmd], 17
    je short dlgApproved
    cmp byte [cmd], 13
    jb short dlgApproved
    jmp near labBegin
dlgApproved:
    mov byte [exitCode], 0
    mov si, dlgYes
    cmp byte [cmd], 17
    jne short dlgApprovedTone
    mov si, playYes
dlgApprovedTone:
    mov di, toneYes
    jmp short dlgResult
dlgTimeout:
    mov byte [exitCode], 3
    mov si, dlgExpired
    jmp short dlgNegative
dlgEsc:
    mov byte [exitCode], 2
    mov si, dlgNo
dlgNegative:
    mov di, toneNo
dlgResult:
    call toneStop
    mov [toneSeq], di
    mov word [toneNext], 0
    call dlgOutcome
    call dosClock
    mov [startTick], ax
    mov word [dlgElapsed], 0
dlgFeedback:
    int 0x28
    cld
    call dlgSame
    jb short dlgCancel
    call dlgTime
    jb short dlgCancel
    cmp ax, 85
    jae short dlgRestore
    call toneStep
    jmp short dlgFeedback

dlgCancel:
    mov byte [exitCode], 1
dlgRestore:
    call toneStop
    ; On a page flip, restore only the saved page. A changed mode or
    ; geometry invalidates the old rectangle. Never switch video modes.
    call dlgGeometry
    jb short dlgFree
    mov byte [dlgWrite], 1
    call dlgCells
    mov dx, [dlgCursor]
    mov bh, [dlgPage]
    mov ah, 2
    int 0x10
    mov cx, [dlgShape]
    mov ah, 1
    int 0x10
dlgFree:
    mov es, [dlgSeg]
    xor ax, ax
    xor di, di
    mov cx, 1200
    cld
    rep stosw
    cmp byte [cmd], 14
    je short dlgRelease
    cmp byte [cmd], 17
    jne short dlgDone
    cmp byte [exitCode], 0
    jne short dlgDone
    call dlgSame
    jb short dlgLaunchAbort
    jmp near playRun
dlgLaunchAbort:
    mov byte [exitCode], 1
    jmp short dlgDone
dlgRelease:
    mov ah, 0x49
    int 0x21
    jmp near ramFinish
dlgDone:
    jmp near exitLocal

dlgTime:
    call dosElapsed
    cmp ax, [dlgElapsed]
    jb short dlgUnsafe
    jne short dlgMoved
    sub word [dlgBudget], 1
    je short dlgUnsafe
    clc
    ret
dlgMoved:
    mov word [dlgBudget], 65535
    mov [dlgElapsed], ax
    clc
    ret
%include "CELLS.INC"
dlgPaint:
    call dlgFrame
    cmp byte [cmd], 17
    jne short dlgRegular
    jmp near playPaint
dlgRegular:
    mov si, dlgTiny
    cmp byte [dlgWidth], 19
    je short dlgPaintLabels
    mov si, dlgBrand
    call dlgTable
    mov si, dlgLarge
    cmp byte [dlgWidth], 62
    je short dlgPaintLabels
    mov si, dlgSmall
dlgPaintLabels:
    jmp near dlgLabels
dlgLabels:
    call dlgTable
    call dlgMeter
dlgButtons:
    mov si, dlgTinyKeys
    cmp byte [dlgWidth], 19
    je short dlgButtonTable
    mov si, dlgLargeKeys
    cmp byte [dlgWidth], 62
    je short dlgButtonTable
    mov si, dlgSmallKeys
dlgButtonTable:
    call dlgTable
    cmp byte [dlgArmed], 0
    jne short dlgBtnDone
    mov si, dlgTinyWait
    cmp byte [dlgWidth], 19
    je short dlgButtonWait
    mov si, dlgLargeWait
    cmp byte [dlgWidth], 62
    je short dlgButtonWait
    mov si, dlgSmallWait
dlgButtonWait:
    call dlgTable
dlgBtnDone:
    ret

; The two larger sizes also have a bar with one solid cell per second.
dlgMeter:
    mov dx, 0x070e
    cmp byte [dlgWidth], 19
    je short dlgDigits
    mov dx, 0x0c13
    cmp byte [dlgWidth], 62
    je short dlgBar
    mov dl, 2
dlgBar:
    xor cx, cx
    mov cl, [dlgSeconds]
    mov al, 219
    mov bl, 0x1b
    cmp cl, 5
    ja short dlgDrawBar
    mov bl, 0x1e
dlgDrawBar:
    call dlgSpan
    add dl, [dlgSeconds]
    mov cl, 30
    sub cl, [dlgSeconds]
    je short dlgDigits
    mov al, 176
    mov bl, 0x19
    call dlgSpan
    add dl, 30
    sub dl, [dlgSeconds]
dlgDigits:
    add dl, 1
    xor ax, ax
    mov al, [dlgSeconds]
    mov bl, 10
    div bl
    add ax, 0x3030
    mov bl, 0x1e
    push ax
    call dlgOne
    pop ax
    mov al, ah
    add dl, 1
    call dlgOne
    mov al, 115
    add dl, 1
    call dlgOne
    ret

dlgOutcome:
    cmp byte [dlgWidth], 19
    jne short dlgFullOutcome
    mov si, dlgTinyYes
    cmp byte [exitCode], 0
    je short dlgTinyShow
    mov si, dlgTinyNo
    cmp byte [exitCode], 2
    je short dlgTinyShow
    mov si, dlgTinyTime
dlgTinyShow:
    call dlgTable
    mov si, dlgTinyEnd
    jmp near dlgTable
dlgFullOutcome:
    mov dx, 0x0b01
dlgClearFooter:
    xor cx, cx
    mov cl, [dlgWidth]
    sub cl, 2
    mov al, 32
    mov bl, 0x1f
    call dlgSpan
    add dh, 1
    cmp dh, 16
    jb short dlgClearFooter
    mov dx, 0x0d02
    cmp byte [dlgWidth], 62
    jne short dlgShowResult
    mov dl, 14
dlgShowResult:
    lodsb
    mov bl, al
    jmp near dlgLetter

; IBM PC character set. Color attributes do not require blink changes.
dlgBrand:
    db 1,2,0x30,176,177,178,219,' RDPBoOm8086',0,255
dlgLarge:
    db 1,46,0x30,'LOCAL DEMO',0
    db 3,4,0x1b,201,205,205,205,205,205,205,205,205,187,0
    db 4,4,0x1b,186,0
    db 4,6,0x1a,'C:\>',219,0
    db 4,13,0x1b,186,0
    db 5,4,0x1b,200,205,205,205,209,205,205,205,205,188,0
    db 6,7,0x1b,205,207,205,205,0
    db 3,18,0x1e,'Allow remote control?',0
    db 4,18,0x1f,'Windows 11 PC',0
    db 4,33,0x1b,250,'  Ethernet LAN',0
    db 5,18,0x1b,'One session only',0
    db 7,4,0x1f,'The other PC could see your screen and control',0
    db 8,4,0x1f,'your keyboard and mouse.',0
    db 10,4,0x1b,'This demo will not open a connection.',0
    db 12,4,0x1f,'Auto-decline',0,255
dlgSmall:
    db 1,25,0x30,'LOCAL DEMO',0
    db 3,3,0x1e,'Allow remote control?',0
    db 5,3,0x1f,'Windows 11 PC  /  Ethernet LAN',0
    db 6,3,0x1b,'One session only',0
    db 8,3,0x1f,'The PC could see your screen and',0
    db 9,3,0x1f,'use your keyboard and mouse.',0
    db 10,3,0x1b,'Demo only. No connection opens.',0
    db 11,3,0x1f,'Auto-decline',0,255
dlgLargeKeys:
    db 14,6,0x70,' F10 ',0,14,11,0x2f,'   Allow once   ',0
    db 14,34,0x70,' Esc ',0,14,39,0x4f,'    Decline    ',0,255
dlgSmallKeys:
    db 14,2,0x70,' F10 ',0,14,7,0x2f,' Allow once ',0
    db 14,21,0x70,' Esc ',0,14,26,0x4f,' Decline ',0,255
dlgLargeWait:
    db 14,6,0x17,' F10   Please wait   ',0,255
dlgSmallWait:
    db 14,2,0x17,' F10  Please wait',0,255
dlgYes:
    db 0x2f,'  Approved  /  No session opened  ',0,255
dlgNo:
    db 0x4f,'  Declined  /  No session opened  ',0,255
dlgExpired:
    db 0x70,'  Timed out /  No session opened  ',0,255
; Nineteen columns plus the shadow. Each interior row holds 17 cells.
dlgTiny:
    db 1,1,0x30,'RDPBoOm8086  DEMO',0
    db 2,2,0x1e,'Allow control?',0
    db 3,1,0x1b,'Win 11 / Ethernet',0
    db 4,1,0x1f,'Screen + keyboard',0
    db 5,1,0x1f,'and mouse access.',0
    db 6,2,0x1b,'No link opens.',0
    db 7,1,0x1f,'Auto-decline',0,255
dlgTinyKeys:
    db 8,1,0x70,' F10 ',0,8,6,0x2f,' Allow once ',0
    db 9,1,0x70,' Esc ',0,9,6,0x4f,' Decline    ',0,255
dlgTinyWait:
    db 8,1,0x17,' F10  Please wait',0,255
dlgTinyYes:
    db 8,1,0x2f,'    Approved     ',0,255
dlgTinyNo:
    db 8,1,0x4f,'    Declined     ',0,255
dlgTinyTime:
    db 8,1,0x70,'    Timed out    ',0,255
dlgTinyEnd:
    db 9,1,0x1f,'   No session    ',0,255
dlgPage:
    db 0
dlgMode:
    db 0
dlgVbe:
    dw 0
dlgMono:
    db 0
dlgCols:
    db 0
dlgRows:
    db 0
dlgWidth:
    db 62
dlgHeight:
    db 18
dlgLeft:
    db 9
dlgTop:
    db 0
dlgWrite:
    db 0
dlgSeconds:
    db 30
dlgArmed:
    db 0
dlgOffset:
    dw 0
dlgSeg:
    dw 0
dlgCursor:
    dw 0
dlgShape:
    dw 0
dlgElapsed:
    dw 0
dlgBudget:
    dw 65535
dlgUnlock:
    dw 120
%include "BEEP.INC"
