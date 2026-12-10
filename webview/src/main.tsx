import { createRoot } from 'react-dom/client';
import { App } from './App';
import { keepUndoInTextFields } from './textUndo';
import './styles.css';
import './ui.css';

keepUndoInTextFields();

createRoot(document.getElementById('root')!).render(<App />);
