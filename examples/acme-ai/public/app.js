const plansNode = document.querySelector('#plans');
const statusNode = document.querySelector('#pricing-status');
const dialog = document.querySelector('#checkout');
const content = document.querySelector('#checkout-content');
dialog.querySelector('.close').addEventListener('click', () => dialog.close());

const money = (amount, currency) => new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number(amount));

async function loadPrices() {
  statusNode.classList.remove('error'); statusNode.textContent = 'Creating secure localized quotes…'; plansNode.replaceChildren();
  try {
    const response = await fetch('/api/prices'); const payload = await response.json().catch(() => ({ error: { message: 'Localized pricing is temporarily unavailable. Please try again.' } }));
    if (!response.ok) throw new Error(payload.error?.message || 'Localized pricing is unavailable.');
    statusNode.textContent = 'Live India pricing · Quotes expire automatically';
    payload.data.forEach((plan) => {
      const card = document.createElement('article'); card.className = `plan ${plan.id === 'pro' ? 'featured' : ''}`;
      card.innerHTML = `<h3>${plan.name}</h3><p class="description">${plan.description}</p><div class="global">Global ${money(plan.global.amount, plan.global.currency)}/month</div><div class="price">${money(plan.localized.amount, plan.localized.currency)} <small>/ month</small></div><p class="quote-note">Secure LocalPrice quote<br>expires ${new Date(plan.expiresAt).toLocaleTimeString()}</p><button class="buy">Buy ${plan.name}</button>`;
      card.querySelector('.buy').addEventListener('click', () => checkout(plan)); plansNode.append(card);
    });
  } catch { statusNode.classList.add('error'); statusNode.innerHTML = `Localized pricing is temporarily unavailable. Please try again. <button class="text-button">Try again</button>`; statusNode.querySelector('button').onclick = loadPrices; }
}

async function checkout(plan) {
  content.innerHTML = '<h2>Verifying your price…</h2><p>AcmeAI is asking LocalPrice for the stored checkout amount.</p>'; dialog.showModal();
  let safeMessage = 'We could not confirm your localized price. Please refresh it and try again.';
  try {
    const response = await fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ planId: plan.id, quoteId: plan.quoteId }) });
    const payload = await response.json().catch(() => ({ error: { message: safeMessage } }));
    if (!response.ok) {
      const allowedMessages = new Set(['Your localized price has expired. Please refresh the price.', 'Localized pricing is busy. Please try again shortly.', 'Localized pricing is temporarily unavailable.', 'Localized pricing is temporarily unavailable. Please try again.', 'We could not confirm your localized price. Please try again.', 'This price does not belong to the selected plan. Please refresh it.']);
      safeMessage = allowedMessages.has(payload.error?.message) ? payload.error.message : safeMessage;
      throw new Error('safe checkout failure');
    }
    const data = payload.data; content.innerHTML = `<div class="eyebrow">Mock checkout · no payment processed</div><h2>${data.plan.name} is ready for checkout</h2><p class="verified">✓ LocalPrice quote verified server-side</p><div class="receipt"><div><span>Displayed amount</span><b>${money(plan.localized.amount, plan.localized.currency)}</b></div><div><span>Verified amount</span><b>${money(data.verifiedQuote.amount, data.verifiedQuote.currency)}</b></div><div><span>Payment payload</span><b>${data.paymentSessionPayload.amount} ${data.paymentSessionPayload.currency}</b></div></div><p>${data.message}</p>`;
  } catch { content.innerHTML = `<h2>Price refresh needed</h2><p class="error-message">${safeMessage}</p><button class="primary" id="refresh">Refresh localized prices</button>`; content.querySelector('#refresh').onclick = () => { dialog.close(); loadPrices(); }; }
}

loadPrices();
