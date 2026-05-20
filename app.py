import os
import json
from flask import Flask, request, jsonify, render_template
from chatbot import ChatbotEngine

app = Flask(__name__)

# Paths
INTENTS_JSON_PATH = os.path.join('data', 'intents.json')

# Initialize chatbot engine
engine = ChatbotEngine(model_dir='models')

# Try to load existing model. If not found, train on startup.
if not engine.load_model():
    print("No pre-trained model found. Training default model on startup...")
    if os.path.exists(INTENTS_JSON_PATH):
        engine.train(INTENTS_JSON_PATH, model_type='logistic_regression')
    else:
        print(f"Error: {INTENTS_JSON_PATH} not found. Cannot train model.")

@app.route('/')
def home():
    """
    Renders the main Chatbot interface.
    """
    return render_template('index.html')

@app.route('/api/chat', methods=['POST'])
def chat():
    """
    Endpoint for querying the chatbot model.
    Expects JSON: { "message": "...", "threshold": 0.35 }
    """
    data = request.json or {}
    message = data.get('message', '').strip()
    threshold = float(data.get('threshold', 0.35))
    
    if not message:
        return jsonify({
            "status": "error",
            "message": "Message is empty"
        }), 400
        
    try:
        prediction = engine.predict(message, confidence_threshold=threshold)
        return jsonify({
            "status": "success",
            "response": prediction['response'],
            "tag": prediction['tag'],
            "predicted_tag": prediction['predicted_tag'],
            "confidence": prediction['confidence'],
            "probabilities": prediction['probabilities']
        })
    except Exception as e:
        return jsonify({
            "status": "error",
            "message": f"Prediction error: {str(e)}"
        }), 500

@app.route('/api/intents', methods=['GET', 'POST'])
def handle_intents():
    """
    GET: Returns the current intents dataset.
    POST: Updates the intents dataset on disk.
    """
    if request.method == 'GET':
        if not os.path.exists(INTENTS_JSON_PATH):
            return jsonify({"status": "error", "message": "Intents dataset file not found."}), 404
        
        try:
            with open(INTENTS_JSON_PATH, 'r', encoding='utf-8') as f:
                intents_data = json.load(f)
            return jsonify(intents_data)
        except Exception as e:
            return jsonify({"status": "error", "message": str(e)}), 500
            
    elif request.method == 'POST':
        updated_data = request.json
        if not updated_data or 'intents' not in updated_data:
            return jsonify({"status": "error", "message": "Invalid intents format."}), 400
            
        try:
            # Format and save JSON
            with open(INTENTS_JSON_PATH, 'w', encoding='utf-8') as f:
                json.dump(updated_data, f, indent=2)
            
            # Reload mapping in engine (does not retrain, just updates responses)
            engine.intents_data = updated_data
            
            return jsonify({
                "status": "success",
                "message": "Intents updated successfully. Retrain model to apply modifications to classification patterns."
            })
        except Exception as e:
            return jsonify({"status": "error", "message": str(e)}), 500

@app.route('/api/retrain', methods=['POST'])
def retrain():
    """
    Endpoint to trigger model retraining.
    Expects JSON: { "model_type": "logistic_regression", "ngram_min": 1, "ngram_max": 2 }
    """
    data = request.json or {}
    model_type = data.get('model_type', 'logistic_regression')
    ngram_min = int(data.get('ngram_min', 1))
    ngram_max = int(data.get('ngram_max', 2))
    
    # Validate n-grams
    if ngram_min < 1 or ngram_max < ngram_min:
        return jsonify({
            "status": "error",
            "message": "Invalid ngram settings. Min must be >= 1 and Max >= Min."
        }), 400
        
    try:
        stats = engine.train(
            INTENTS_JSON_PATH, 
            model_type=model_type, 
            ngram_range=(ngram_min, ngram_max)
        )
        return jsonify({
            "status": "success",
            "message": f"Model successfully retrained using {model_type}.",
            "stats": stats
        })
    except Exception as e:
        return jsonify({
            "status": "error",
            "message": f"Retraining failed: {str(e)}"
        }), 500

@app.route('/api/stats', methods=['GET'])
def get_stats():
    """
    Returns current dataset stats calculated with Pandas.
    """
    try:
        stats = engine.get_training_stats()
        return jsonify({
            "status": "success",
            "stats": stats
        })
    except Exception as e:
        return jsonify({
            "status": "error",
            "message": str(e)
        }), 500

if __name__ == '__main__':
    # Start flask application
    app.run(debug=True, host='127.0.0.1', port=5000)
