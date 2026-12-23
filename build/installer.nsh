; CapyWorship - Script NSIS para habilitar reglas de Firewall en red local (LAN y mDNS)
; Se ejecuta automáticamente al instalar y limpia las reglas al desinstalar.

!macro customInstall
  DetailPrint "Configurando reglas de Firewall de Windows para CapyWorship (LAN y Control Remoto)..."
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="CapyWorship LAN (TCP 3456)"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="CapyWorship LAN (TCP 3456)" dir=in action=allow protocol=TCP localport=3456 profile=any enable=yes'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="CapyWorship mDNS (UDP 5353)"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="CapyWorship mDNS (UDP 5353)" dir=in action=allow protocol=UDP localport=5353 profile=any enable=yes'
!macroend

!macro customUnInstall
  DetailPrint "Eliminando reglas de Firewall de CapyWorship..."
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="CapyWorship LAN (TCP 3456)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="CapyWorship mDNS (UDP 5353)"'
!macroend
