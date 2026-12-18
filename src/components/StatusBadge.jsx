import {
  CheckCircle2,
  Clock,
  Inbox,
  PackageCheck,
  Search,
  ThumbsUp,
  Truck,
  Wrench,
  XCircle,
} from 'lucide-react';
import { OS_STATUS_LIST } from '../utils/constants';

const STATUS_ICONS = {
  Recebido: Inbox,
  'Em análise': Search,
  'Aguardando aprovação': Clock,
  'Aguardando peças': PackageCheck,
  'Em manutenção': Wrench,
  Concluído: CheckCircle2,
  'Pronto para retirada': ThumbsUp,
  Entregue: Truck,
  Cancelado: XCircle,
};

export default function StatusBadge({ status }) {
  const cfg = OS_STATUS_LIST.find((s) => s.value === status) || OS_STATUS_LIST[0];
  const Icon = STATUS_ICONS[status] || Inbox;

  return (
    <span className={`status-badge ${cfg.className}`}>
      <Icon size={13} />
      <span>{cfg.label}</span>
    </span>
  );
}
