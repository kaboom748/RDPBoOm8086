; Mutable fields used only by the CONFIG.SYS option parser, report
; and inventory builder. Keep the column padding and field order intact.
bad:
    db 0
warning:
%ifdef MINRAM
    db 13,10,'Invalid options. /COM1-4 /LPT1-3 /TX /BIOS /BAUD=9600 /PKT=60',13,10
%else
    db 13,10,'Invalid options. /COM1-4 /LPT1-3 /TX /BIOS /BAUD=9600 /PKT=60 /LOG',13,10
%endif
    db 'LAN  /IP=a.b.c.d or /DHCP  [/WEB]',13,10,'$'
title:
%ifdef VIEW150
%ifdef MINRAM
    db 13,10,'RDPBoOm8086  1.50 LEAN LAB  DOS  '
%else
%ifdef FULL151
%ifdef FULL152
%ifdef FULL153
%ifdef FULL154
%ifdef FULL155
%ifdef FULL170
%ifdef POLL170
%ifdef APP170C
%ifdef APP170D
%ifdef APP170E
%ifdef APP170F
%ifdef APP170G
%ifdef APP170H
%ifdef APP170I
%ifdef APP170J
%ifdef APP190
    db 13,10,'RDPBoOm8086  1.90F LAB  DOS  '
%else
    db 13,10,'RDPBoOm8086  1.70J LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.70I LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.70H LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.70G LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.70F LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.70E LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.70D LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.70C LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.70B LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.70 LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.55 LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.54 LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.53 LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.52 LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.51 LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.50 LAB  DOS  '
%endif
%endif
%else
%ifdef RAM140
%ifdef MINRAM
    db 13,10,'RDPBoOm8086  1.40 LEAN LAB  DOS  '
%else
    db 13,10,'RDPBoOm8086  1.40 LAB  DOS  '
%endif
%else
    db 13,10,'RDPBoOm8086  1.34 LAB  DOS  '
%endif
%endif
dosText:
    db ' '
dosMajor:
    db '0.0'
dosMinor:
    db '0'
    db 13,10,'BIOS equipment '
equipment:
    db '0000h'
    db 13,10,'BIOS RAM '
ramText:
    db '    '
ram:
    db '0 KB  Video mode '
mode:
    db '00h  Page '
pageText:
    db '  '
pageNumber:
    db '0  Columns '
colsText:
    db '    '
cols:
    db '0',13,10,'Hard disks '
disksText:
    db '  '
disks:
    db '0  Floppies '
floppies:
    db '0',13,10,'FPU '
fpu:
    db '0  Key flags '
keyboard:
    db '00h',13,10,'Selected  COM'
selCom:
    db '1  LPT'
selLpt:
    db '1  BIOS COM['
comMark:
    db '?]  LPT['
lptMark:
    db '?]',13,10,'Packet driver INT '
pkt:
    db '---',13,10,'$'
machine:
    db '00'
romDate:
    db '00/00/00'
port1:
port2:
port3:
port4:
port5:
port6:
port7:
    db '----'
