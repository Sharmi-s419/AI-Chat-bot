import os
from chatbot import ChatbotEngine

def run_tests():
    print("=== Chatbot Engine Verification ===")
    
    # 1. Initialize chatbot engine
    engine = ChatbotEngine(model_dir='models')
    
    # Check intents JSON existence
    intents_path = os.path.join('data', 'intents.json')
    if not os.path.exists(intents_path):
        print(f"ERROR: Intents file not found at {intents_path}")
        return
        
    print("Found intents dataset. Starting model training...")
    
    # 2. Train model (Logistic Regression)
    try:
        stats = engine.train(intents_path, model_type='logistic_regression')
        print("\nTraining completed successfully! Statistics:")
        print(f"Total training patterns: {stats['total_patterns']}")
        print(f"Unique intent tags: {stats['unique_tags']}")
        print(f"Average pattern length (words): {stats['avg_pattern_word_count']}")
        print(f"Max pattern length (words): {stats['max_pattern_word_count']}")
    except Exception as e:
        print(f"ERROR during training: {e}")
        return

    # 3. Test queries
    test_queries = [
        "Hello there!",
        "Can you explain what Pandas is in Python?",
        "Tell me a funny joke",
        "Who are you?",
        "What is Scikit-learn?",
        "gibberish input representing unknown query"
    ]
    
    print("\n=== Running Query Tests ===")
    for query in test_queries:
        result = engine.predict(query, confidence_threshold=0.35)
        print(f"\nQuery: '{query}'")
        print(f" -> Predicted Tag:  {result['predicted_tag']}")
        print(f" -> Resolved Tag:   {result['tag']}")
        print(f" -> Confidence:     {result['confidence']:.4f}")
        print(f" -> Response:       {result['response']}")
        
        # Verify classification probabilities
        top_probs = sorted(result['probabilities'].items(), key=lambda x: x[1], reverse=True)[:3]
        print(" -> Top 3 Probabilities:")
        for tag, prob in top_probs:
            print(f"    * {tag}: {prob:.4f}")

    print("\n=== Verification Successful ===")

if __name__ == '__main__':
    run_tests()
