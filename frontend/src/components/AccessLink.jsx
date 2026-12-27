// Link de uso único para a pessoa criar a própria senha. Quem convida copia e manda
// por onde quiser; a senha nunca passa por aqui.
import React, { useState } from 'react';
import { Copy, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Input, Modal } from './ui';

/** O código vai depois do #: o navegador não o manda ao servidor nem o deixa em registros. */
const urlOf = (token) => `${window.location.origin}/entrar#${token}`;
const validity = (hours) => (hours >= 48 ? `${Math.round(hours / 24)} dias` : `${hours} horas`);

const AccessLink = ({ name, link, onClose }) => {
  const [copied, setCopied] = useState(false);
  const url = urlOf(link.token);
  const invite = link.purpose === 'CONVITE';
  const message = invite ? `Oi, ${name.split(' ')[0]}! Este é o seu acesso ao Razão Clara. Abra o link e crie a sua senha: ${url}` : `Oi, ${name.split(' ')[0]}! Abra o link para criar uma senha nova no Razão Clara: ${url}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); } catch { toast.error('Não consegui copiar. Selecione o link e copie com Ctrl+C.'); }
  };
  return (
    <Modal
      open onClose={onClose} title={invite ? `Convite de ${name}` : `Senha nova para ${name}`}
      description={`Mande este link só para ${name}. Quem abrir cria a senha e entra.`}
      footer={<><Button onClick={onClose}>Fechar</Button><Button icon={MessageCircle} onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener')}>Mandar pelo WhatsApp</Button><Button variant="primary" icon={Copy} onClick={copy}>{copied ? 'Copiado' : 'Copiar link'}</Button></>}
    >
      <Input readOnly aria-label="Link de acesso" value={url} onFocus={(e) => e.target.select()} className="num" />
      <p className="mt-3 text-sm text-ink-2">Vale por {validity(link.valid_hours)} e funciona uma vez só. Depois de fechar esta janela, ele não aparece mais: se perder, gere outro, e o anterior deixa de valer.</p>
    </Modal>
  );
};

export default AccessLink;
