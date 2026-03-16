(define (problem points-capacity)
    (:domain student-sprints-discrete)

    (:objects
        t1 t2 t3 t4 - task
        s1 s2 - student
    )

    (:init
        (not-started t1)
        (not-started t2)
        (not-started t3)
        (not-started t4)
        
        ;; Costos de les tasques
        (= (task-cost t1) 5.0)
        (= (task-cost t2) 4.0)
        (= (task-cost t3) 6.0)
        (= (task-cost t4) 5.0)
               
        ;; Nova configuració: Capacitat per estudiant
        (= (student-capacity s1) 10.0)
        (= (student-capacity s2) 5.0)
        
        ;; Inicialitzem a 0 els punts gastats
        (= (student-points-spent s1) 0.0)
        (= (student-points-spent s2) 0.0)
        
        (= (sprint-count) 0)
        
        ;; Dependències
        (depends-on t2 t1)
        (depends-on t4 t3)
    )

    (:goal
        (and
            (completed t1)
            (completed t2)
            (completed t3)
            (completed t4)
        )
    )

    (:metric minimize (sprint-count))
)