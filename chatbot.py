import os
import json
import string
import random
import numpy as np
import pandas as pd
import joblib

import nltk
from nltk.stem import WordNetLemmatizer

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.naive_bayes import MultinomialNB
from sklearn.svm import LinearSVC
from sklearn.calibration import CalibratedClassifierCV
from sklearn.pipeline import Pipeline

# Download necessary NLTK resource packages quietly
def download_nltk_resources():
    resources = [
        ('tokenizers/punkt', 'punkt'),
        ('tokenizers/punkt_tab', 'punkt_tab'),
        ('corpora/wordnet', 'wordnet')
    ]
    for path, package in resources:
        try:
            nltk.data.find(path)
        except (LookupError, AttributeError):
            try:
                nltk.download(package, quiet=True)
            except Exception as e:
                print(f"Error downloading NLTK package {package}: {e}")

# Call downloads
download_nltk_resources()

class ChatbotEngine:
    def __init__(self, model_dir='models'):
        self.model_dir = model_dir
        self.pipeline_path = os.path.join(self.model_dir, 'chatbot_pipeline.pkl')
        self.intents_mapping_path = os.path.join(self.model_dir, 'intents_mapping.json')
        self.lemmatizer = WordNetLemmatizer()
        self.pipeline = None
        self.intents_data = None
        
        # Ensure directories exist
        os.makedirs(self.model_dir, exist_ok=True)
        
    def clean_and_tokenize(self, text):
        """
        Tokenizes text, removes punctuation, lowercases, and lemmatizes.
        Passed to TfidfVectorizer as a custom tokenizer.
        """
        if not text or not isinstance(text, str):
            return []
        
        # Lowercase and remove punctuation
        text_clean = text.translate(str.maketrans('', '', string.punctuation)).lower()
        
        # Tokenize using NLTK
        try:
            tokens = nltk.word_tokenize(text_clean)
        except Exception:
            # Fallback simple split if NLTK tokenization fails
            tokens = text_clean.split()
            
        # Lemmatize
        lemmatized_tokens = [self.lemmatizer.lemmatize(token) for token in tokens if token.strip()]
        return lemmatized_tokens

    def load_intents_json(self, json_path):
        """
        Loads intents from a JSON file and returns the dictionary.
        """
        with open(json_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
        self.intents_data = data
        return data

    def prepare_dataframe(self, intents_data):
        """
        Uses Pandas to parse intent JSON patterns into a structured DataFrame.
        """
        rows = []
        for intent in intents_data['intents']:
            tag = intent['tag']
            for pattern in intent['patterns']:
                rows.append({
                    'pattern': pattern,
                    'tag': tag
                })
        
        # Create Pandas DataFrame
        df = pd.DataFrame(rows)
        return df

    def train(self, json_path, model_type='logistic_regression', ngram_range=(1, 2)):
        """
        Loads training data, builds the ML Pipeline, trains the classifier, and serializes it.
        """
        # Load and prepare data
        intents_data = self.load_intents_json(json_path)
        df = self.prepare_dataframe(intents_data)
        
        if df.empty:
            raise ValueError("Training dataset is empty. Check your intents JSON file.")

        # Set up classifier based on selection
        if model_type == 'naive_bayes':
            classifier = MultinomialNB(alpha=1.0)
        elif model_type == 'svc':
            # CalibratedClassifierCV wraps LinearSVC to supply probability scores (predict_proba)
            classifier = CalibratedClassifierCV(estimator=LinearSVC(C=1.0, random_state=42, dual='auto'))
        else:
            # Default to Logistic Regression
            classifier = LogisticRegression(C=10.0, random_state=42, max_iter=200)

        # Create Scikit-learn Pipeline
        # We set token_pattern=None since we provide a custom callable tokenizer
        pipeline = Pipeline([
            ('vectorizer', TfidfVectorizer(
                tokenizer=self.clean_and_tokenize,
                token_pattern=None,
                ngram_range=ngram_range,
                lowercase=True
            )),
            ('classifier', classifier)
        ])

        # Train/Fit the model using raw patterns and intent tags
        X = df['pattern'].values
        y = df['tag'].values
        pipeline.fit(X, y)
        
        # Cache pipeline and intents data in memory
        self.pipeline = pipeline
        
        # Save trained pipeline
        joblib.dump(pipeline, self.pipeline_path)
        
        # Save intents mapping (responses)
        with open(self.intents_mapping_path, 'w', encoding='utf-8') as f:
            json.dump(intents_data, f, indent=2)
            
        print(f"Model successfully trained using '{model_type}' and saved to {self.pipeline_path}")
        return self.get_training_stats(df)

    def load_model(self):
        """
        Loads the trained model and intents mapping from files.
        """
        if os.path.exists(self.pipeline_path) and os.path.exists(self.intents_mapping_path):
            try:
                self.pipeline = joblib.load(self.pipeline_path)
                with open(self.intents_mapping_path, 'r', encoding='utf-8') as f:
                    self.intents_data = json.load(f)
                return True
            except Exception as e:
                print(f"Error loading model: {e}")
                return False
        return False

    def predict(self, text, confidence_threshold=0.35):
        """
        Predicts the intent tag of an input text and calculates confidence scores.
        """
        if self.pipeline is None:
            loaded = self.load_model()
            if not loaded:
                return {
                    "tag": "fallback",
                    "confidence": 0.0,
                    "probabilities": {},
                    "response": "I haven't been trained yet. Please train the model first!"
                }

        # Predict intent probabilities
        classes = self.pipeline.classes_
        probabilities = self.pipeline.predict_proba([text])[0]
        
        # Create label -> probability mapping
        prob_dict = {str(c): float(p) for c, p in zip(classes, probabilities)}
        
        # Find index of best tag
        best_idx = np.argmax(probabilities)
        best_tag = str(classes[best_idx])
        confidence = float(probabilities[best_idx])
        
        # Handle fallback if confidence is below threshold
        resolved_tag = best_tag
        if confidence < confidence_threshold:
            resolved_tag = "fallback"

        # Generate response
        response = self.generate_response(resolved_tag)

        return {
            "tag": resolved_tag,
            "predicted_tag": best_tag,  # Original predicted tag even if fell back
            "confidence": confidence,
            "probabilities": prob_dict,
            "response": response
        }

    def generate_response(self, tag):
        """
        Selects a random response for the given tag from the intents dictionary.
        """
        if not self.intents_data:
            return "I'm sorry, I don't have my intent database loaded."
        
        # Fallback responses list in case tag is 'fallback' or not found
        fallback_responses = [
            "I'm sorry, I didn't quite understand that. Can you please rephrase?",
            "I am still learning! Could you try asking that in a different way?",
            "Hmm, I don't have an answer for that yet. Ask me about NLP, Pandas, or Scikit-learn!",
            "I couldn't match your query to a known intent. Try adjusting the classification parameters or training dataset!"
        ]
        
        if tag == "fallback":
            return random.choice(fallback_responses)
            
        for intent in self.intents_data.get('intents', []):
            if intent['tag'] == tag:
                return random.choice(intent['responses'])
                
        return random.choice(fallback_responses)

    def get_training_stats(self, df=None):
        """
        Computes training statistics using Pandas.
        """
        if df is None:
            if self.intents_data:
                df = self.prepare_dataframe(self.intents_data)
            else:
                return {}

        # Class counts using Pandas
        class_counts = df['tag'].value_counts().to_dict()
        total_patterns = len(df)
        unique_tags = len(class_counts)
        
        # Text statistics
        pattern_lengths = df['pattern'].apply(lambda x: len(x.split()))
        avg_pattern_length = float(pattern_lengths.mean())
        max_pattern_length = int(pattern_lengths.max())
        
        return {
            "total_patterns": total_patterns,
            "unique_tags": unique_tags,
            "class_distribution": class_counts,
            "avg_pattern_word_count": round(avg_pattern_length, 2),
            "max_pattern_word_count": max_pattern_length
        }
