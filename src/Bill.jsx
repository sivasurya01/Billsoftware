import { useState, useEffect, useRef, useCallback } from 'react';

const WORD_TO_NUM = {
  one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  ஒரு: 1, ஒன்று: 1, இரண்டு: 2, மூன்று: 3, நான்கு: 4, ஐந்து: 5,
  ஆறு: 6, ஏழு: 7, எட்டு: 8, ஒன்பது: 9, பத்து: 10,
  இருபது: 20, முப்பது: 30, நாற்பது: 40, ஐம்பது: 50,
  அறுபது: 60, எழுபது: 70, எண்பது: 80, தொண்ணூறு: 90,
  நூறு: 100
};

const PRICE_WORDS = new Set(['price', 'cost', 'rupee', 'rupees', 'rs', 'ரூபாய்', 'ரூபா', 'விலை']);
const QUANTITY_WORDS = new Set([
  'quantity', 'qty', 'count', 'unit', 'units', 'piece', 'pieces',
  'எண்ணிக்கை', 'அளவு', 'பொருட்கள்'
]);
const COMMAND_WORDS = new Set([
  'add', 'please', 'to', 'at', 'for', 'of', 'and', 'is', 'செர்', 'சேர்',
  'சேர்க்க', 'போடு', 'வேண்டும்', 'தயவு', 'செய்து'
]);

function parseVoiceCommand(command) {
  const tokens = command.toLowerCase().match(/\d+(?:[.,]\d+)?|[a-z]+|[\u0B80-\u0BFF]+/gi) || [];
  const numbers = [];
  const nameParts = [];

  tokens.forEach((token, index) => {
    const parsedNumber = /^\d/.test(token) ? Number(token.replace(',', '.')) : WORD_TO_NUM[token];
    if (parsedNumber !== undefined && Number.isFinite(parsedNumber)) {
      numbers.push({ value: parsedNumber, tokenIndex: index });
    } else if (
      !PRICE_WORDS.has(token) &&
      !QUANTITY_WORDS.has(token) &&
      !COMMAND_WORDS.has(token) &&
      token !== '₹'
    ) {
      nameParts.push(token);
    }
  });

  if (!nameParts.length || !numbers.length) return null;

  let price;
  let quantity;
  numbers.forEach(({ value, tokenIndex }) => {
    const previous = tokens[tokenIndex - 1];
    const next = tokens[tokenIndex + 1];
    if (PRICE_WORDS.has(previous) || PRICE_WORDS.has(next)) price = value;
    if (QUANTITY_WORDS.has(previous) || QUANTITY_WORDS.has(next)) quantity = value;
  });

  if (numbers.length === 1) {
    if (price === undefined) price = numbers[0].value;
  } else {
    const firstProductToken = tokens.findIndex((token) => nameParts.includes(token));
    const firstNumber = numbers[0];
    const quantityComesFirst = firstNumber.tokenIndex < firstProductToken;
    if (price === undefined) {
      price = quantityComesFirst ? numbers[numbers.length - 1].value : firstNumber.value;
    }
    if (quantity === undefined) {
      quantity = quantityComesFirst ? firstNumber.value : numbers[numbers.length - 1].value;
    }
  }

  return { name: nameParts.join(' ').trim(), price, quantity: quantity === undefined ? 1 : quantity };
}

export default function VoiceBillingApp() {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [statusMessage, setStatusMessage] = useState(() => {
    const supported = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    return supported
      ? 'Say one or more products with prices; quantity defaults to 1. Listening continues until stopped.'
      : 'Speech Recognition is not supported in this browser. Please use Chrome or Edge.';
  });
  const [billItems, setBillItems] = useState([]);
  const [language, setLanguage] = useState('en-IN');
  const recognitionRef = useRef(null);
  const handleVoiceCommandRef = useRef(null);
  const nextItemId = useRef(1);
  const processedResultIndex = useRef(0);

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => {
      processedResultIndex.current = 0;
      setIsListening(true);
      setStatusMessage('Listening... Speak your command.');
    };

    recognition.onresult = (event) => {
      let currentTranscript = '';
      for (let i = 0; i < event.results.length; i++) {
        currentTranscript += event.results[i][0].transcript;
      }
      setTranscript(currentTranscript);

      for (let i = Math.max(event.resultIndex, processedResultIndex.current); i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          handleVoiceCommandRef.current(event.results[i][0].transcript.toLowerCase().trim());
          processedResultIndex.current = i + 1;
        }
      }
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      setStatusMessage(`Mic error: ${event.error}`);
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognitionRef.current = recognition;
  }, []);

  const toggleListening = () => {
    if (!recognitionRef.current) return;
    if (isListening) {
      recognitionRef.current.stop();
    } else {
      setTranscript('');
      recognitionRef.current.start();
    }
  };

  const handleVoiceCommand = useCallback((command) => {
    if (
      command.includes('clear bill') ||
      command.includes('reset bill') ||
      command.includes('பில் அழி') ||
      command.includes('பில்லை அழி')
    ) {
      setBillItems([]);
      setStatusMessage('Bill cleared.');
      return;
    }

    if (command.startsWith('remove ') || command.startsWith('delete ')) {
      const itemToRemove = command.replace(/^(remove|delete)\s+/, '').trim();
      setBillItems((prev) => prev.filter((item) => item.name.toLowerCase() !== itemToRemove));
      setStatusMessage(`Removed "${itemToRemove}" from bill.`);
      return;
    }

    const commands = command
      .split(/,(?!\d)|;|\b(?:and then|then|and)\b|மற்றும்/gi)
      .map((part) => part.trim())
      .filter(Boolean);
    let parsedItems = commands.map(parseVoiceCommand);
    if (
      parsedItems.some((item) => !item) &&
      commands.length > 1 &&
      !/[,;]/.test(command) &&
      (command.match(/\d+(?:[.,]\d+)?/g) || []).length === 1
    ) {
      parsedItems = [parseVoiceCommand(command)];
    }
    if (
      parsedItems.some((item) => !item || item.price < 0 || item.quantity <= 0)
    ) {
      setStatusMessage(`Could not understand: "${command}". Say each product with its price, separated by "and" or a pause.`);
      return;
    }

    const items = parsedItems.map((parsed) => {
      const item = { ...parsed, qty: parsed.quantity, id: nextItemId.current };
      nextItemId.current += 1;
      return item;
    });
    setBillItems((previousItems) => [...previousItems, ...items]);
    setStatusMessage(
      items.length === 1
        ? `Added ${items[0].qty} × ${items[0].name.toUpperCase()} at ₹${items[0].price.toFixed(2)}`
        : `Added ${items.length} products to the bill.`
    );
  }, []);
  useEffect(() => {
    handleVoiceCommandRef.current = handleVoiceCommand;
  }, [handleVoiceCommand]);

  const updateQty = (id, delta) => {
    setBillItems((prev) =>
      prev
        .map((item) => (item.id === id ? { ...item, qty: item.qty + delta } : item))
        .filter((item) => item.qty > 0)
    );
  };

  const deleteItem = (id) => {
    setBillItems((prev) => prev.filter((item) => item.id !== id));
  };

  const subtotal = billItems.reduce((sum, item) => sum + item.price * item.qty, 0);

  return (
    <div className="invoice-container" style={styles.container}>
      <h2 style={styles.header}>Venkatesan Store</h2>
      <div style={{ textAlign: 'end' }}>
      <p>Polagam Rd, kothapatter thoppu, Nagapattinum</p>
      <p>Cell - 9751338676</p>
      </div>

      {/* Voice Control Panel */}
      <div className="no-print" style={styles.voiceBox}>
        <label style={styles.languageLabel}>
          Speech language:{' '}
          <select
            value={language}
            onChange={(event) => {
              setLanguage(event.target.value);
              if (recognitionRef.current) recognitionRef.current.lang = event.target.value;
            }}
            style={styles.languageSelect}
          >
            <option value="en-IN">English</option>
            <option value="ta-IN">தமிழ் (Tamil)</option>
          </select>
        </label>
        <button
          onClick={toggleListening}
          style={{
            ...styles.micButton,
            backgroundColor: isListening ? '#dc2626' : '#2563eb',
          }}
        >
          {isListening ? '⏹ Stop Listening' : 'Add Product'}
        </button>

        <div style={styles.transcriptBox}>
          <strong>Live Speech:</strong> {transcript || '...'}
        </div>
        <div style={styles.statusText}>{statusMessage}</div>
      </div>

      {/* Invoice Table */}
      <table style={styles.table}>
        <thead>
          <tr style={styles.tableHeader}>
            <th style={styles.th}>Item</th>
            <th style={styles.th}>Price</th>
            <th style={styles.th}>Qty</th>
            <th style={styles.th}>Total</th>
            <th className="print-hidden" style={styles.th}>Action</th>
          </tr>
        </thead>
        <tbody>
          {billItems.length === 0 ? (
            <tr>
              <td colSpan="5" style={styles.emptyRow}>
                No items added yet. Say "milk price 30 and rice price 50" or "add 2 milk at 30".
              </td>
            </tr>
          ) : (
            billItems.map((item) => {
              const itemTotal = item.price * item.qty;
              return (
                <tr key={item.id} style={styles.tr}>
                  <td style={styles.td}>{item.name.toUpperCase()}</td>
                  <td style={styles.td}>₹{item.price.toFixed(2)}</td>
                  <td style={styles.td}>
                    <button className="print-hidden" onClick={() => updateQty(item.id, -1)} style={styles.qtyBtn}>-</button>
                    <span style={{ margin: '0 8px' }}>{item.qty}</span>
                    <button className="print-hidden" onClick={() => updateQty(item.id, 1)} style={styles.qtyBtn}>+</button>
                  </td>
                  <td style={styles.td}>₹{itemTotal.toFixed(2)}</td>
                  <td className="print-hidden" style={styles.td}>
                    <button
                      type="button"
                      aria-label={`Delete ${item.name}`}
                      onClick={() => deleteItem(item.id)}
                      style={styles.deleteBtn}
                    >
                      🗑️
                    </button>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>

      {/* Summary Footer */}
      <div style={styles.summary}>
        <h3 style={{ margin: '8px 0 0 0' }}>Total: ₹{subtotal.toFixed(2)}</h3>
        <button
          className="no-print"
          onClick={() => window.print()}
          disabled={billItems.length === 0}
          style={styles.printBtn}
        >
          🖨️ Print Invoice
        </button>
      </div>
    </div>
  );
}

const styles = {
  container: { maxWidth: '700px', margin: '30px auto', fontFamily: 'sans-serif', padding: '20px', border: '1px solid #ddd', borderRadius: '8px' },
  header: { marginTop: 0, textAlign: 'center' },
  voiceBox: { padding: '16px', backgroundColor: '#f8fafc', borderRadius: '8px', textAlign: 'center', marginBottom: '16px', border: '1px solid #e2e8f0' },
  languageLabel: { display: 'block', marginBottom: '12px', color: '#334155' },
  languageSelect: { marginLeft: '4px', padding: '4px' },
  micButton: { color: '#fff', border: 'none', padding: '12px 24px', fontSize: '16px', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' },
  transcriptBox: { marginTop: '12px', fontSize: '16px', color: '#1e293b' },
  statusText: { marginTop: '6px', fontSize: '14px', color: '#64748b' },
  table: { width: '100%', borderCollapse: 'collapse', marginBottom: '20px' },
  tableHeader: { backgroundColor: '#f1f5f9', textAlign: 'left' },
  th: { padding: '10px', borderBottom: '2px solid #cbd5e1' },
  td: { padding: '10px', borderBottom: '1px solid #e2e8f0' },
  emptyRow: { textAlign: 'center', padding: '20px', color: '#94a3b8' },
  qtyBtn: { padding: '2px 8px', cursor: 'pointer' },
  deleteBtn: { border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '16px' },
  summary: { textAlign: 'right', borderTop: '2px solid #e2e8f0', paddingTop: '12px' },
  printBtn: { marginTop: '12px', padding: '10px 20px', backgroundColor: '#16a34a', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '15px' }
};
