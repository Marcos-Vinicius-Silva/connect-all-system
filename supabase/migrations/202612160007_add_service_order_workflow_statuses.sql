alter type public.service_order_status
  add value if not exists 'aguardando_peca' after 'aguardando_aprovacao';

alter type public.service_order_status
  add value if not exists 'interrompido' after 'pago';
